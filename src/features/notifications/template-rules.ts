import { getErrorMessage, isApiError } from "@/lib/api/errors";
import type { NotificationTemplateChannel, NotificationTemplateDataType, NotificationTemplateErrorCode, NotificationTemplatePurpose, NotificationTemplateStatus } from "@/api/types/notification-templates";

export const CHANNELS: NotificationTemplateChannel[] = ["EMAIL", "SMS", "PUSH", "IN_APP", "WHATSAPP"];
export const PURPOSES: NotificationTemplatePurpose[] = ["TRANSACTIONAL", "SECURITY", "SYSTEM", "MARKETING"];
export const STATUSES: NotificationTemplateStatus[] = ["DRAFT", "ACTIVE", "RETIRED", "REVOKED"];
export const DATA_TYPES: NotificationTemplateDataType[] = ["STRING", "NUMBER", "DATETIME", "URL"];

export const CHANNEL_LABEL: Record<NotificationTemplateChannel, string> = { EMAIL: "Email", SMS: "SMS", PUSH: "Push", IN_APP: "In-app", WHATSAPP: "WhatsApp" };

export type ContentField = "subject" | "title" | "bodyText" | "bodyHtml";

/** NotificationTemplateValidator.ValidateChannelContent: which fields are required / forbidden per channel. */
export const CHANNEL_RULES: Record<NotificationTemplateChannel, { required: ContentField[]; forbidden: ContentField[]; note: string }> = {
  EMAIL: { required: ["subject"], forbidden: ["title"], note: "Email needs a subject and a text and/or HTML body. Title is not allowed." },
  SMS: { required: ["bodyText"], forbidden: ["subject", "title", "bodyHtml"], note: "SMS supports a plain-text body only." },
  PUSH: { required: ["title", "bodyText"], forbidden: [], note: "Push needs a title and a text body." },
  IN_APP: { required: ["title", "bodyText"], forbidden: [], note: "In-app needs a title and a text body." },
  WHATSAPP: { required: ["bodyText"], forbidden: [], note: "WhatsApp needs a text body." },
};

export const PARAM_NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

export interface ContentValues {
  subject: string;
  title: string;
  bodyText: string;
  bodyHtml: string;
}

const blank = (s: string | null | undefined) => !s || !s.trim();

/** Mirrors ValidateChannelContent. Returns field → message. */
export function channelContentIssues(channel: NotificationTemplateChannel, v: ContentValues): Partial<Record<ContentField, string>> {
  const issues: Partial<Record<ContentField, string>> = {};
  const rule = CHANNEL_RULES[channel];
  for (const f of rule.required) if (blank(v[f])) issues[f] = "Required for this channel.";
  for (const f of rule.forbidden) if (!blank(v[f])) issues[f] = "Not allowed for this channel.";
  if (channel === "EMAIL" && blank(v.bodyText) && blank(v.bodyHtml)) issues.bodyText = "Provide a text body, an HTML body, or both.";
  return issues;
}

/** Mirrors ValidatePlaceholders: every {{name}} must be a valid, declared parameter; no stray braces. */
export function placeholderIssue(v: ContentValues, declared: string[]): string | null {
  const all = `${v.subject} ${v.title} ${v.bodyText} ${v.bodyHtml}`;
  const names = new Set(declared.map((d) => d.toLowerCase()));
  const re = /\{\{([^}]*)\}\}/g;
  for (const m of all.matchAll(re)) {
    const content = m[1];
    if (!PARAM_NAME_RE.test(content)) return `"{{${content}}}" is not a valid placeholder. Use {{name}} with letters, digits and underscores, no spaces.`;
    if (!names.has(content.toLowerCase())) return `Placeholder {{${content}}} is not declared as a parameter.`;
  }
  const remaining = all.replace(re, "");
  if (remaining.includes("{{") || remaining.includes("}}")) return "Content contains unmatched {{ or }}.";
  return null;
}

/** Extracts {{names}} used in content, for "add missing parameters" convenience. */
export function usedPlaceholders(v: ContentValues): string[] {
  const all = `${v.subject} ${v.title} ${v.bodyText} ${v.bodyHtml}`;
  const out = new Map<string, string>();
  for (const m of all.matchAll(/\{\{([^}]*)\}\}/g)) if (PARAM_NAME_RE.test(m[1])) out.set(m[1].toLowerCase(), m[1]);
  return [...out.values()];
}

const MESSAGES: Record<NotificationTemplateErrorCode, string> = {
  FORBIDDEN: "You don't have permission to perform this action (or the permission service is unavailable).",
  NOTIFICATION_TEMPLATE_NOT_FOUND: "This template no longer exists.",
  TEMPLATE_CODE_EXISTS: "A template with this code already exists for this channel.",
  TEMPLATE_VERSION_NOT_FOUND: "This template version was not found. Refresh and try again.",
  TEMPLATE_DRAFT_ALREADY_EXISTS: "This template already has a draft. Edit or activate the existing draft first.",
  TEMPLATE_NOT_EDITABLE: "Only draft versions can be edited.",
  TEMPLATE_VERSION_CONFLICT: "This version was changed by someone else. The latest data has been reloaded — review it and try again.",
  TEMPLATE_INVALID_STATE: "This version is not in a state that allows this action. Refresh and try again.",
  TEMPLATE_CONTENT_INVALID: "The content is not valid for this channel (check required fields and {{placeholders}}).",
  TEMPLATE_PARAMETER_INVALID: "One or more parameters are invalid (name format, data type, order, or duplicate names).",
  TEMPLATE_PLACEHOLDER_UNDECLARED: "The content uses a {{placeholder}} that is not declared as a parameter.",
  TEMPLATE_ACTIVATION_DISABLED: "Activation is switched off on the server for now. The draft is kept; activate it once the backend team turns activation on.",
  TEMPLATE_APPROVAL_REQUIRED_OR_STALE: "This draft needs approval by a second admin before it can go live (or it changed after approval).",
  TEMPLATE_APPROVAL_STALE: "The draft changed after it was approved. Ask a second admin to approve it again.",
  APPROVAL_MAKER_CHECKER_VIOLATION: "You can't approve a draft you wrote. Another admin with approve permission must approve it.",
  APPROVAL_ACTOR_REQUIRED: "Your session could not be identified. Sign in again and retry.",
  REVOCATION_REASON_REQUIRED: "Enter a reason for revoking this version.",
  TEMPLATE_REVOKED_CANNOT_RESTORE: "A revoked version can't be restored.",
  PREVIEW_SECURITY_VALIDATION_FAILED: "The preview was blocked by the security checks (unsafe HTML, a link to a host that isn't allowed, or a sensitive value in the wrong place).",
  TEMPLATE_SECURITY_POLICY_BLOCKED: "This template is protected by the security policy and can't be activated from the console.",
  TEMPLATE_PRODUCER_NOT_READY: "The backend doesn't send this notification's data yet, so it can't go live.",
  TEMPLATE_READINESS_UNVERIFIED: "This template's backend readiness hasn't been verified yet.",
  TEMPLATE_PARAMETER_PRODUCER_NOT_SUPPORTED: "A {{placeholder}} isn't supplied by the backend for this notification. Remove it or ask the backend team to add it.",
  TEMPLATE_PARAMETER_TYPE_MISMATCH: "A parameter's data type doesn't match what the backend sends.",
  TEMPLATE_PARAMETER_OPTIONALITY_MISMATCH: "A parameter is marked required but the backend may leave it empty (or the other way round).",
  TEMPLATE_FRAGMENT_UNSUPPORTED: "The template uses an HTML fragment the backend can't build yet.",
  TEMPLATE_READINESS_ARTIFACT_MISSING: "The server's readiness file is missing. Ask the backend team to redeploy.",
  TEMPLATE_READINESS_ARTIFACT_INVALID: "The server's readiness file failed its integrity check. Ask the backend team to redeploy.",
  TEMPLATE_READINESS_RELEASE_MISMATCH: "The server's readiness file is from a different release. Ask the backend team to redeploy.",
  TEMPLATE_CHANNEL_NOT_ACTIVATION_READY: "This channel can't be activated yet.",
  TEMPLATE_PARAMETER_SENSITIVITY_DOWNGRADE_FORBIDDEN: "A sensitive parameter can't be made less sensitive.",
  TEMPLATE_PARAMETER_SENSITIVITY_INVALID: "A parameter has an unknown sensitivity value.",
  TEMPLATE_SUBJECT_CREDENTIAL_FORBIDDEN: "Codes, reset links and invitation links can't go in the subject line. Move them to the body.",
  TEMPLATE_REVOKED_CANNOT_TEST: "A revoked version can't be used for a test email.",
  TEST_EMAIL_DISABLED: "Test emails are switched off on the server.",
  TEST_EMAIL_RECIPIENT_NOT_ALLOWLISTED: "That address isn't on the server's test allowlist. Ask the backend team to add it.",
  TEST_EMAIL_RATE_LIMITED: "Too many test emails for this template. Wait a minute and try again.",
  TEST_EMAIL_CONFIRMATION_REQUIRED: "Tick the confirmation box to send a test email.",
  TEST_EMAIL_SINGLE_VALID_RECIPIENT_REQUIRED: "Enter one valid email address.",
  TEST_EMAIL_CHANNEL_UNSUPPORTED: "Test emails are only available for email templates.",
  TARGET_ENVIRONMENT_REQUIRED: "Enter the server environment name to import.",
  TARGET_ENVIRONMENT_MISMATCH: "The environment name doesn't match the server. Nothing was imported.",
  TRUSTED_ENVIRONMENT_REQUIRED: "The server's environment isn't configured, so imports are blocked.",
  IMPORT_ACTOR_REQUIRED: "Your session could not be identified. Sign in again and retry.",
  IMPORT_SERVICE_NOT_CONFIGURED: "Import isn't set up on this server.",
  STALE_IMPORT_PLAN: "Templates changed since the dry run. Run the dry run again, then import.",
  STALE_IMPORT_PLAN_EXECUTION_CONFLICT: "Some templates changed during the import. Run the dry run again and review.",
};

/** Auth / invitation templates (CanonicalTemplateSensitivityRegistry.IsProtectedTemplate). */
export const isProtectedTemplate = (code: string) => code.startsWith("AUTH_") || code === "COMPANY_INVITATION";

/** NotificationTemplateService.IsFinanciallySensitiveTemplate. */
export const isFinancialTemplate = (code: string) => ["FINANCE_", "BUYER_PAYMENT_", "BUYER_REFUND_", "SELLER_PAYOUT_"].some((p) => code.startsWith(p));

/**
 * Handoff v1.0 §22–23: protected and financial templates always need a second admin's approval. An ordinary template
 * whose draft the server already reports as activation-ready (simplified workflow) skips the approval step.
 */
export function approvalRequired(code: string, activationReady: boolean | undefined): boolean {
  if (isProtectedTemplate(code) || isFinancialTemplate(code)) return true;
  return activationReady !== true;
}

export function templateErrorCode(error: unknown): string | undefined {
  return isApiError(error) ? error.code : undefined;
}

export function templateErrorMessage(error: unknown): string {
  const code = templateErrorCode(error);
  if (code && code in MESSAGES) return MESSAGES[code as NotificationTemplateErrorCode];
  return getErrorMessage(error);
}

/** Plain-language text for a server code (e.g. activationBlockerCode); falls back to the code itself. */
export function templateCodeMessage(code: string): string {
  if (code === "NO_DRAFT_VERSION") return "There's no draft yet. Create a new draft version to change this template.";
  return code in MESSAGES ? MESSAGES[code as NotificationTemplateErrorCode] : humanizeCode(code);
}

const humanizeCode = (c: string) => c.charAt(0) + c.slice(1).toLowerCase().replace(/_/g, " ") + ".";

/**
 * Account emails (sign-up code, password reset, sign-in alert, welcome, company invitation) are fetched by the
 * identity service, which refuses a version without subject, HTML body, text body and parameters. Activating such a
 * version stops every customer from getting their verification code, so these are required here.
 */
export const ACCOUNT_EMAIL_CODES = new Set(["AUTH_EMAIL_VERIFICATION_CODE", "AUTH_PASSWORD_RESET", "AUTH_NEW_SIGN_IN", "AUTH_WELCOME", "COMPANY_INVITATION"]);

export function accountEmailIssue(
  templateCode: string,
  channel: string,
  v: { subject?: string | null; bodyText?: string | null; bodyHtml?: string | null; parameters?: readonly unknown[] | null },
): string | null {
  if (channel !== "EMAIL" || !ACCOUNT_EMAIL_CODES.has(templateCode.trim().toUpperCase())) return null;
  const missing = [
    !v.subject?.trim() && "subject",
    !v.bodyHtml?.trim() && "HTML body",
    !v.bodyText?.trim() && "text body",
    !v.parameters?.length && "at least one parameter",
  ].filter(Boolean);
  return missing.length ? `Account emails need ${missing.join(", ")}. Without them customers can't receive this email (for example the sign-up code).` : null;
}

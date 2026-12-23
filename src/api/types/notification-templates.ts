/**
 * Notification template admin API types (services/notification-integration, /api/v1/admin/notification-templates/*).
 * See docs/contracts/files-notifications-search.md §B.
 */

/** ISO-8601 date-time string. */
type IsoDateTime = string;

/** C# Domain.Constants.NotificationTemplateChannels (case-sensitive). */
export type NotificationTemplateChannel = 'EMAIL' | 'WHATSAPP' | 'SMS' | 'PUSH' | 'IN_APP';

/** C# Domain.Constants.NotificationTemplatePurposes (case-sensitive). */
export type NotificationTemplatePurpose = 'TRANSACTIONAL' | 'SECURITY' | 'SYSTEM' | 'MARKETING';

/** C# Domain.Constants.NotificationTemplateStatuses. */
export type NotificationTemplateStatus = 'DRAFT' | 'ACTIVE' | 'RETIRED' | 'REVOKED';

/** C# Domain.Constants.NotificationTemplateDataTypes (case-sensitive). */
export type NotificationTemplateDataType = 'STRING' | 'NUMBER' | 'DATETIME' | 'URL';

/** Permission codes checked by [RequiresPlatformPermission] via user-organization. */
export type NotificationTemplatePermission =
  | 'notification-templates.view'
  | 'notification-templates.create'
  | 'notification-templates.update'
  | 'notification-templates.activate'
  | 'notification-templates.deactivate'
  | 'notification-templates.approve'
  | 'notification-templates.revoke'
  | 'notification-templates.import'
  | 'notification-templates.test-email';

/** Values of ErrorResponse.error emitted by AdminNotificationTemplatesController / attribute / validator. */
export type NotificationTemplateErrorCode =
  | 'FORBIDDEN'
  | 'NOTIFICATION_TEMPLATE_NOT_FOUND'
  | 'TEMPLATE_CODE_EXISTS'
  | 'TEMPLATE_VERSION_NOT_FOUND'
  | 'TEMPLATE_DRAFT_ALREADY_EXISTS'
  | 'TEMPLATE_NOT_EDITABLE'
  | 'TEMPLATE_VERSION_CONFLICT'
  | 'TEMPLATE_INVALID_STATE'
  | 'TEMPLATE_CONTENT_INVALID'
  | 'TEMPLATE_PARAMETER_INVALID'
  | 'TEMPLATE_PLACEHOLDER_UNDECLARED'
  | 'TEMPLATE_ACTIVATION_DISABLED'
  | 'TEMPLATE_APPROVAL_REQUIRED_OR_STALE'
  | 'TEMPLATE_APPROVAL_STALE'
  | 'APPROVAL_MAKER_CHECKER_VIOLATION'
  | 'APPROVAL_ACTOR_REQUIRED'
  | 'REVOCATION_REASON_REQUIRED'
  | 'TEMPLATE_REVOKED_CANNOT_RESTORE'
  | 'PREVIEW_SECURITY_VALIDATION_FAILED'
  | 'TEMPLATE_SECURITY_POLICY_BLOCKED'
  | 'TEMPLATE_PRODUCER_NOT_READY'
  | 'TEMPLATE_READINESS_UNVERIFIED'
  | 'TEMPLATE_PARAMETER_PRODUCER_NOT_SUPPORTED'
  | 'TEMPLATE_PARAMETER_TYPE_MISMATCH'
  | 'TEMPLATE_PARAMETER_OPTIONALITY_MISMATCH'
  | 'TEMPLATE_FRAGMENT_UNSUPPORTED'
  | 'TEMPLATE_READINESS_ARTIFACT_MISSING'
  | 'TEMPLATE_READINESS_ARTIFACT_INVALID'
  | 'TEMPLATE_READINESS_RELEASE_MISMATCH'
  | 'TEMPLATE_CHANNEL_NOT_ACTIVATION_READY'
  | 'TEMPLATE_PARAMETER_SENSITIVITY_DOWNGRADE_FORBIDDEN'
  | 'TEMPLATE_PARAMETER_SENSITIVITY_INVALID'
  | 'TEMPLATE_SUBJECT_CREDENTIAL_FORBIDDEN'
  | 'TEMPLATE_REVOKED_CANNOT_TEST'
  | 'TEST_EMAIL_DISABLED'
  | 'TEST_EMAIL_RECIPIENT_NOT_ALLOWLISTED'
  | 'TEST_EMAIL_RATE_LIMITED'
  | 'TEST_EMAIL_CONFIRMATION_REQUIRED'
  | 'TEST_EMAIL_SINGLE_VALID_RECIPIENT_REQUIRED'
  | 'TEST_EMAIL_CHANNEL_UNSUPPORTED'
  | 'TARGET_ENVIRONMENT_REQUIRED'
  | 'TARGET_ENVIRONMENT_MISMATCH'
  | 'TRUSTED_ENVIRONMENT_REQUIRED'
  | 'IMPORT_ACTOR_REQUIRED'
  | 'IMPORT_SERVICE_NOT_CONFIGURED'
  | 'STALE_IMPORT_PLAN'
  | 'STALE_IMPORT_PLAN_EXECUTION_CONFLICT';

/** C# EnvelopeResponse<T>. */
export interface NotificationEnvelope<T> {
  success: boolean;
  data: T;
}

/** C# ErrorResponse. message is "" for everything except FORBIDDEN ("Insufficient permissions."). */
export interface NotificationErrorResponse {
  error: NotificationTemplateErrorCode;
  message: string;
  currentConcurrencyVersion?: number | null;
}

/** C# NotificationTemplateParameterDto (request item). name: ^[A-Za-z][A-Za-z0-9_]*$, unique case-insensitively; displayOrder >= 0. */
export interface NotificationTemplateParameterDto {
  name: string;
  dataType: NotificationTemplateDataType;
  isRequired: boolean;
  description: string | null;
  displayOrder: number;
  /** ORDINARY when omitted (server resolves the canonical default). */
  sensitivity?: string | null;
  allowedContexts?: string[] | null;
}

/** C# CreateNotificationTemplateRequest. templateCode 1..150 chars. Channel-specific content rules apply. */
export interface CreateNotificationTemplateRequest {
  templateCode: string;
  channel: NotificationTemplateChannel;
  purpose: NotificationTemplatePurpose;
  subject: string | null;
  title: string | null;
  bodyText: string | null;
  bodyHtml: string | null;
  parameters: NotificationTemplateParameterDto[];
}

/** C# UpdateNotificationTemplateDraftRequest (full replacement of content + parameters). */
export interface UpdateNotificationTemplateDraftRequest {
  expectedVersion: number;
  subject: string | null;
  title: string | null;
  bodyText: string | null;
  bodyHtml: string | null;
  parameters: NotificationTemplateParameterDto[];
}

/** C# ActivateNotificationTemplateRequest. */
export interface ActivateNotificationTemplateRequest {
  expectedVersion: number;
}

/** C# RetireNotificationTemplateRequest. */
export interface RetireNotificationTemplateRequest {
  expectedVersion: number;
}

/** Query for GET /api/v1/admin/notification-templates. */
export interface NotificationTemplateListQuery {
  page?: number; // default 1, clamped >= 1
  pageSize?: number; // default 20, clamped 1..100
  search?: string; // LIKE %search% on templateCode
  channel?: NotificationTemplateChannel;
  purpose?: NotificationTemplatePurpose;
  status?: NotificationTemplateStatus; // templates having ANY version in this status
}

/** C# NotificationTemplateSummaryResponse. */
export interface NotificationTemplateSummaryResponse {
  templateId: string;
  templateCode: string;
  channel: NotificationTemplateChannel;
  purpose: NotificationTemplatePurpose;
  activeVersionId: string | null;
  activeVersionNumber: number | null;
  draftVersionId: string | null;
  draftVersionNumber: number | null;
  latestVersionNumber: number | null;
  latestStatus: NotificationTemplateStatus | null;
  hasDraft: boolean;
  createdAtUtc: IsoDateTime;
  createdByUserId: string | null;
  updatedAtUtc: IsoDateTime | null;
  updatedByUserId: string | null;
  /** ORDINARY, or AUTH_CREDENTIAL for protected (OTP / password-reset) templates. */
  securityClassification: string;
  producerReadiness: string | null;
  /** Always false on the list; exact draft evaluation on the detail GET. */
  activationReady: boolean;
  aggregateRevision: number;
  readinessEvaluationScope: string | null;
  activationBlockerCode: string | null;
  /** Four separate readiness dimensions (handoff v1.0 §9); keep them visually distinct. */
  templateReady: boolean;
  contractReady: boolean;
  businessTriggerConnected: boolean;
  /** activeVersionId != null. */
  enabled: boolean;
}

/** C# NotificationTemplateListResponse. */
export interface NotificationTemplateListResponse {
  items: NotificationTemplateSummaryResponse[];
  page: number;
  pageSize: number;
  totalCount: number;
}

/** C# NotificationTemplateVersionParameterResponse. */
export interface NotificationTemplateVersionParameterResponse {
  parameterId: string;
  versionId: string;
  name: string;
  dataType: NotificationTemplateDataType;
  isRequired: boolean;
  description: string | null;
  displayOrder: number;
  sensitivity: string | null;
  /** Comma-separated tokens as stored (e.g. "TEXT,URL_QUERY"), or null. */
  allowedContexts: string | null;
}

/** C# NotificationTemplateVersionResponse. concurrencyVersion is the value to send as expectedVersion. */
export interface NotificationTemplateVersionResponse {
  versionId: string;
  templateId: string;
  versionNumber: number;
  concurrencyVersion: number;
  status: NotificationTemplateStatus;
  subject: string | null;
  title: string | null;
  bodyText: string | null;
  bodyHtml: string | null;
  sourceFingerprint: string | null;
  parameters: NotificationTemplateVersionParameterResponse[];
  createdAtUtc: IsoDateTime;
  createdByUserId: string | null;
  updatedAtUtc: IsoDateTime | null;
  updatedByUserId: string | null;
  activatedAtUtc: IsoDateTime | null;
  activatedByUserId: string | null;
  retiredAtUtc: IsoDateTime | null;
  retiredByUserId: string | null;
  approvedAtUtc: IsoDateTime | null;
  approvedByUserId: string | null;
  /** The concurrencyVersion that was approved; a later edit makes the approval stale. */
  approvedRevision: number | null;
  approvedFingerprint: string | null;
  revokedAtUtc: IsoDateTime | null;
  revokedByUserId: string | null;
  revocationReason: string | null;
}

/** Anonymous data of create / create-next-draft / update-draft responses. */
export interface NotificationTemplateVersionRef {
  versionId: string;
  concurrencyVersion: number;
}

/** Anonymous data of activate / retire responses. */
export interface NotificationTemplateVersionTransition extends NotificationTemplateVersionRef {
  status: 'ACTIVE' | 'RETIRED' | 'REVOKED' | 'DRAFT';
}

/** C# ApproveNotificationTemplateRequest. */
export interface ApproveNotificationTemplateRequest {
  expectedVersion: number;
}

/** Anonymous data of the approve response. concurrencyVersion is unchanged by approval. */
export interface NotificationTemplateApproval extends NotificationTemplateVersionRef {
  approved: boolean;
}

/** C# RevokeNotificationTemplateRequest. reason is mandatory. Any status except REVOKED. */
export interface RevokeNotificationTemplateRequest {
  expectedVersion: number;
  reason: string;
}

/** C# RestoreNotificationTemplateDraftRequest. Source must be ACTIVE or RETIRED. */
export interface RestoreNotificationTemplateDraftRequest {
  sourceVersionId: string;
}

/** C# ValidateNotificationTemplateRequest (unsaved content). */
export interface ValidateNotificationTemplateRequest {
  templateCode: string | null;
  channel: NotificationTemplateChannel;
  purpose: NotificationTemplatePurpose;
  subject: string | null;
  title: string | null;
  bodyText: string | null;
  bodyHtml: string | null;
  parameters: NotificationTemplateParameterDto[];
}

/** C# NotificationTemplateValidationIssue. severity: ERROR | WARNING | INFO. */
export interface NotificationTemplateValidationIssue {
  code: string;
  severity: string;
  field: string;
  parameterName: string | null;
  message: string;
  suggestedCorrection: string | null;
  blocksSave: boolean;
  blocksPreview: boolean;
  blocksActivation: boolean;
}

/** C# NotificationTemplateValidationResponse. */
export interface NotificationTemplateValidationResponse {
  isValidForSave: boolean;
  isPreviewReady: boolean;
  isActivationReady: boolean;
  securityClassification: string;
  issues: NotificationTemplateValidationIssue[];
  templateIntegrationStatus: string | null;
  missingProducerParameters: string[] | null;
  typeMismatchParameters: string[] | null;
  unsupportedFragments: string[] | null;
  operationalActivationEnabled: boolean;
  artifactStatus: string | null;
  isTechnicallyActivationReady: boolean;
  readinessEvaluationScope: string;
  activationBlockerCode: string | null;
}

/** C# PreviewNotificationTemplateRequest. Send versionId to preview a saved version; values are always synthetic. */
export interface PreviewNotificationTemplateRequest {
  versionId?: string | null;
  subject?: string | null;
  title?: string | null;
  bodyText?: string | null;
  bodyHtml?: string | null;
  parameters?: NotificationTemplateParameterDto[] | null;
  sampleValues?: Record<string, string> | null;
  viewport?: 'DESKTOP' | 'MOBILE' | 'BOTH';
}

/** C# NotificationTemplatePreviewResponse. renderedBodyHtml MUST only go into a sandboxed iframe srcdoc. */
export interface NotificationTemplatePreviewResponse {
  templateCode: string;
  channel: string;
  versionId: string | null;
  renderedSubject: string;
  renderedBodyText: string;
  renderedBodyHtml: string;
  sandboxIsolationRequired: boolean;
  recommendedIframeSandbox: string;
  recommendedCsp: string;
  usedSyntheticValuesOnly: boolean;
  validation: NotificationTemplateValidationResponse;
  warnings: string[];
}

/** C# NotificationTemplateParameterDiff. changeType: ADDED | REMOVED | MODIFIED. */
export interface NotificationTemplateParameterDiff {
  name: string;
  changeType: string;
  leftDataType: string | null;
  rightDataType: string | null;
  leftIsRequired: boolean | null;
  rightIsRequired: boolean | null;
  leftSensitivity: string | null;
  rightSensitivity: string | null;
  securityRelevant: boolean;
}

/** C# NotificationTemplateVersionComparisonResponse. */
export interface NotificationTemplateVersionComparisonResponse {
  templateCode: string;
  channel: string;
  leftVersionId: string;
  leftVersionNumber: number;
  rightVersionId: string;
  rightVersionNumber: number;
  subjectChanged: boolean;
  bodyTextChanged: boolean;
  bodyHtmlChanged: boolean;
  leftSubject: string | null;
  rightSubject: string | null;
  leftBodyText: string | null;
  rightBodyText: string | null;
  leftBodyHtml: string | null;
  rightBodyHtml: string | null;
  parameterDiffs: NotificationTemplateParameterDiff[];
  hasSecurityRelevantChanges: boolean;
}

/** C# NotificationTemplateAuditEntryResponse. */
export interface NotificationTemplateAuditEntryResponse {
  auditId: string;
  templateId: string;
  versionId: string | null;
  templateCode: string;
  channel: string;
  operation: string;
  actorUserId: string | null;
  previousRevision: number | null;
  newRevision: number | null;
  sourceFingerprint: string | null;
  correlationId: string | null;
  outcome: string;
  details: string | null;
  occurredAtUtc: IsoDateTime;
}

/** C# NotificationTemplateAuditListResponse. */
export interface NotificationTemplateAuditListResponse {
  items: NotificationTemplateAuditEntryResponse[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export type NotificationTemplateListEnvelope = NotificationEnvelope<NotificationTemplateListResponse>;
export type NotificationTemplateSummaryEnvelope = NotificationEnvelope<NotificationTemplateSummaryResponse>;
export type NotificationTemplateHistoryEnvelope = NotificationEnvelope<NotificationTemplateVersionResponse[]>;
export type NotificationTemplateVersionRefEnvelope = NotificationEnvelope<NotificationTemplateVersionRef>;
export type NotificationTemplateTransitionEnvelope = NotificationEnvelope<NotificationTemplateVersionTransition>;
export type NotificationTemplateVersionEnvelope = NotificationEnvelope<NotificationTemplateVersionResponse>;
export type NotificationTemplateApprovalEnvelope = NotificationEnvelope<NotificationTemplateApproval>;
export type NotificationTemplateValidationEnvelope = NotificationEnvelope<NotificationTemplateValidationResponse>;
export type NotificationTemplatePreviewEnvelope = NotificationEnvelope<NotificationTemplatePreviewResponse>;
export type NotificationTemplateComparisonEnvelope = NotificationEnvelope<NotificationTemplateVersionComparisonResponse>;
export type NotificationTemplateAuditEnvelope = NotificationEnvelope<NotificationTemplateAuditListResponse>;

/** Normalised EmailDeliveryStatuses. */
export type EmailDeliveryStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED' | 'RETRY_PENDING' | 'RECONCILIATION_REQUIRED' | 'SKIPPED';

/** C# EmailDeliveryHistoryItemResponse. */
export interface EmailDeliveryHistoryItemResponse {
  deliveryId: string;
  sourceEventId: string;
  templateCode: string;
  channel: string;
  templateVersion: number;
  recipientEmail: string;
  /** Raw DB status (SENDING, RETRY, UNKNOWN, ...). */
  status: string;
  deliveryStatus: EmailDeliveryStatus | string;
  attemptCount: number;
  maxAttempts: number;
  lastErrorCode: string | null;
  nextAttemptAtUtc: IsoDateTime | null;
  sentAtUtc: IsoDateTime | null;
  createdAtUtc: IsoDateTime;
  updatedAtUtc: IsoDateTime;
  /** a971246a (23 Dec). Optional: older deployments/rows don't send them. */
  maskedRecipient?: string | null;
  /** True for SENT: the mail server accepted it; inbox delivery isn't confirmed. */
  isSmtpAcceptedOnly?: boolean | null;
  lastAttemptAtUtc?: IsoDateTime | null;
  nextEligibleRetryAtUtc?: IsoDateTime | null;
  correlationId?: string | null;
}

/** C# EmailDeliveryHistoryListResponse. */
export interface EmailDeliveryHistoryListResponse {
  items: EmailDeliveryHistoryItemResponse[];
  page: number;
  pageSize: number;
  totalCount: number;
}

/** C# SendSyntheticTestEmailRequest. Recipient must be on the server allowlist. */
export interface SendSyntheticTestEmailRequest {
  versionId: string;
  recipientEmail: string;
  confirmSyntheticTest: boolean;
}

/** C# SyntheticTestEmailResponse. */
export interface SyntheticTestEmailResponse {
  templateCode: string;
  versionId: string;
  recipientEmail: string;
  renderedSubject: string;
  usedSyntheticValuesOnly: boolean;
  sentViaTransport: boolean;
  outcomeCode: string;
  sentAtUtc: IsoDateTime;
}

/** C# ImportNotificationTemplateCandidateDto. */
export interface ImportNotificationTemplateCandidateDto {
  templateCode: string;
  channel: string;
  purpose: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  parameters: NotificationTemplateParameterDto[];
  expectedFingerprint?: string | null;
}

/** C# ImportNotificationTemplateDraftsRequest. Draft-only; never activates or sends. */
export interface ImportNotificationTemplateDraftsRequest {
  candidates: ImportNotificationTemplateCandidateDto[];
  dryRun: boolean;
  confirmExecution: boolean;
  targetEnvironment: string;
  expectedPlanFingerprint?: string | null;
}

/** C# DraftImportAction, serialised as its number (no string enum converter). */
export const DRAFT_IMPORT_ACTIONS = ['CREATE_TEMPLATE_AND_DRAFT', 'CREATE_NEW_DRAFT_VERSION', 'IDENTICAL_EXISTING_DRAFT', 'IDENTICAL_EXISTING_VERSION', 'CONFLICT_REQUIRES_REVIEW', 'VALIDATION_FAILED', 'AUTHORIZATION_BLOCKED'] as const;

/** C# DraftImportItemResult. */
export interface DraftImportItemResult {
  templateCode: string;
  channel: string;
  action: number | string;
  sourceFingerprint: string;
  existingFingerprint: string | null;
  existingActiveVersionId: string | null;
  existingActiveVersionNumber: number | null;
  createdOrMatchedVersionId: string | null;
  errorCode: string | null;
}

/** C# DraftImportReport. */
export interface DraftImportReport {
  dryRun: boolean;
  totalCandidates: number;
  validCandidates: number;
  invalidCandidates: number;
  createdTemplates: number;
  createdDraftVersions: number;
  identicalExisting: number;
  conflicts: number;
  failedOperations: number;
  authSensitiveCount: number;
  activationAuthorized: boolean;
  operationalEmailSends: number;
  items: DraftImportItemResult[];
  planFingerprint: string;
}

export type EmailDeliveryHistoryEnvelope = NotificationEnvelope<EmailDeliveryHistoryListResponse>;
export type SyntheticTestEmailEnvelope = NotificationEnvelope<SyntheticTestEmailResponse>;
export type DraftImportEnvelope = NotificationEnvelope<DraftImportReport>;

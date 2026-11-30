import { http } from "@/lib/api/client";
import { unwrapData } from "@/lib/api/envelope";
import type {
  DraftImportEnvelope,
  DraftImportReport,
  EmailDeliveryHistoryEnvelope,
  EmailDeliveryHistoryListResponse,
  ImportNotificationTemplateDraftsRequest,
  SendSyntheticTestEmailRequest,
  SyntheticTestEmailEnvelope,
  SyntheticTestEmailResponse,
  NotificationTemplateApproval,
  NotificationTemplateApprovalEnvelope,
  NotificationTemplateAuditEnvelope,
  NotificationTemplateAuditListResponse,
  NotificationTemplateComparisonEnvelope,
  NotificationTemplatePreviewEnvelope,
  NotificationTemplatePreviewResponse,
  NotificationTemplateValidationEnvelope,
  NotificationTemplateValidationResponse,
  NotificationTemplateVersionComparisonResponse,
  NotificationTemplateVersionEnvelope,
  PreviewNotificationTemplateRequest,
  ValidateNotificationTemplateRequest,
  CreateNotificationTemplateRequest,
  NotificationTemplateChannel,
  NotificationTemplateHistoryEnvelope,
  NotificationTemplateListEnvelope,
  NotificationTemplateListQuery,
  NotificationTemplateListResponse,
  NotificationTemplateSummaryEnvelope,
  NotificationTemplateSummaryResponse,
  NotificationTemplateTransitionEnvelope,
  NotificationTemplateVersionRef,
  NotificationTemplateVersionRefEnvelope,
  NotificationTemplateVersionResponse,
  NotificationTemplateVersionTransition,
  UpdateNotificationTemplateDraftRequest,
} from "@/api/types/notification-templates";

/**
 * notification-integration /api/v1/admin/notification-templates. Success: { success, data }.
 * Errors: { error, message } where message is "" except for FORBIDDEN.
 * The list is server-paginated (page/pageSize clamped 1..100); version history is a full array.
 * Contract: docs/contracts/files-notifications-search.md §B
 */
const BASE = "/api/v1/admin/notification-templates";
const seg = encodeURIComponent;
const templatePath = (templateCode: string, channel: NotificationTemplateChannel | string) => `${BASE}/${seg(templateCode)}/${seg(channel)}`;

export const notificationTemplatesService = {
  list: async (query: NotificationTemplateListQuery, signal?: AbortSignal) =>
    unwrapData<NotificationTemplateListResponse>(
      await http.get<NotificationTemplateListEnvelope>(BASE, {
        signal,
        query: {
          page: query.page,
          pageSize: query.pageSize,
          search: query.search,
          channel: query.channel,
          purpose: query.purpose,
          status: query.status,
        },
      }),
    ),

  get: async (templateCode: string, channel: string, signal?: AbortSignal) =>
    unwrapData<NotificationTemplateSummaryResponse>(await http.get<NotificationTemplateSummaryEnvelope>(templatePath(templateCode, channel), { signal })),

  /** All versions, newest first. */
  versions: async (templateCode: string, channel: string, signal?: AbortSignal) =>
    unwrapData<NotificationTemplateVersionResponse[]>(await http.get<NotificationTemplateHistoryEnvelope>(`${templatePath(templateCode, channel)}/versions`, { signal })),

  /** Creates the template with version 1 in DRAFT. Responds 200 (not 201). */
  create: async (body: CreateNotificationTemplateRequest) =>
    unwrapData<NotificationTemplateVersionRef>(await http.post<NotificationTemplateVersionRefEnvelope>(BASE, body)),

  /** Copies the ACTIVE (else latest RETIRED) version into a new DRAFT. At most one draft per template. */
  createDraft: async (templateCode: string, channel: string) =>
    unwrapData<NotificationTemplateVersionRef>(await http.post<NotificationTemplateVersionRefEnvelope>(`${templatePath(templateCode, channel)}/versions`)),

  /** Full replacement of content + parameters of a DRAFT version. */
  updateDraft: async (templateCode: string, channel: string, versionId: string, body: UpdateNotificationTemplateDraftRequest) =>
    unwrapData<NotificationTemplateVersionRef>(
      await http.put<NotificationTemplateVersionRefEnvelope>(`${templatePath(templateCode, channel)}/versions/${seg(versionId)}`, body),
    ),

  /** DRAFT → ACTIVE; the previous ACTIVE version becomes RETIRED. */
  activate: async (templateCode: string, channel: string, versionId: string, expectedVersion: number) =>
    unwrapData<NotificationTemplateVersionTransition>(
      await http.post<NotificationTemplateTransitionEnvelope>(`${templatePath(templateCode, channel)}/versions/${seg(versionId)}/activate`, { expectedVersion }),
    ),

  /** ACTIVE → RETIRED. */
  retire: async (templateCode: string, channel: string, versionId: string, expectedVersion: number) =>
    unwrapData<NotificationTemplateVersionTransition>(
      await http.post<NotificationTemplateTransitionEnvelope>(`${templatePath(templateCode, channel)}/versions/${seg(versionId)}/retire`, { expectedVersion }),
    ),

  /** One exact version (content, parameters with sensitivity, approval/revocation fields). */
  version: async (templateCode: string, channel: string, versionId: string, signal?: AbortSignal) =>
    unwrapData<NotificationTemplateVersionResponse>(await http.get<NotificationTemplateVersionEnvelope>(`${templatePath(templateCode, channel)}/versions/${seg(versionId)}`, { signal })),

  /** Checks unsaved content; never saves. isActivationReady is always false here. */
  validate: async (body: ValidateNotificationTemplateRequest, signal?: AbortSignal) =>
    unwrapData<NotificationTemplateValidationResponse>(await http.post<NotificationTemplateValidationEnvelope>(`${BASE}/validate`, body, { signal })),

  /** Renders with synthetic values only; never sends email. Show renderedBodyHtml in a sandboxed iframe only. */
  preview: async (templateCode: string, channel: string, body: PreviewNotificationTemplateRequest, signal?: AbortSignal) =>
    unwrapData<NotificationTemplatePreviewResponse>(await http.post<NotificationTemplatePreviewEnvelope>(`${templatePath(templateCode, channel)}/preview`, body, { signal })),

  compare: async (templateCode: string, channel: string, leftVersionId: string, rightVersionId: string, signal?: AbortSignal) =>
    unwrapData<NotificationTemplateVersionComparisonResponse>(
      await http.get<NotificationTemplateComparisonEnvelope>(`${templatePath(templateCode, channel)}/versions/compare`, { signal, query: { leftVersionId, rightVersionId } }),
    ),

  audit: async (templateCode: string, channel: string, page = 1, pageSize = 20, signal?: AbortSignal) =>
    unwrapData<NotificationTemplateAuditListResponse>(await http.get<NotificationTemplateAuditEnvelope>(`${templatePath(templateCode, channel)}/audit`, { signal, query: { page, pageSize } })),

  /** Maker-checker: the draft's author cannot approve it (409 APPROVAL_MAKER_CHECKER_VIOLATION). */
  approve: async (templateCode: string, channel: string, versionId: string, expectedVersion: number) =>
    unwrapData<NotificationTemplateApproval>(
      await http.post<NotificationTemplateApprovalEnvelope>(`${templatePath(templateCode, channel)}/versions/${seg(versionId)}/approve`, { expectedVersion }),
    ),

  /** Any status except REVOKED → REVOKED. Permanent: a revoked version can't be restored or retried. */
  revoke: async (templateCode: string, channel: string, versionId: string, expectedVersion: number, reason: string) =>
    unwrapData<NotificationTemplateVersionTransition>(
      await http.post<NotificationTemplateTransitionEnvelope>(`${templatePath(templateCode, channel)}/versions/${seg(versionId)}/revoke`, { expectedVersion, reason }),
    ),

  /** Copies an ACTIVE or RETIRED version into a new DRAFT (fails if a draft exists). */
  restore: async (templateCode: string, channel: string, sourceVersionId: string) =>
    unwrapData<NotificationTemplateVersionTransition>(
      await http.post<NotificationTemplateTransitionEnvelope>(`${templatePath(templateCode, channel)}/versions/restore`, { sourceVersionId }),
    ),

  /** Email delivery attempts for this template, newest first. status filters on the normalised value. No retry endpoint exists. */
  deliveries: async (templateCode: string, channel: string, page = 1, pageSize = 20, status?: string, signal?: AbortSignal) =>
    unwrapData<EmailDeliveryHistoryListResponse>(
      await http.get<EmailDeliveryHistoryEnvelope>(`${templatePath(templateCode, channel)}/deliveries`, { signal, query: { page, pageSize, status: status || undefined } }),
    ),

  /** Sends ONE synthetic email to an allowlisted address (server flag TestEmailEnabled, rate-limited). */
  testEmail: async (templateCode: string, channel: string, body: SendSyntheticTestEmailRequest) =>
    unwrapData<SyntheticTestEmailResponse>(await http.post<SyntheticTestEmailEnvelope>(`${templatePath(templateCode, channel)}/test-email`, body)),

  /** Draft-only import. dryRun first; executing needs confirmExecution, the server environment name and the dry run's planFingerprint. */
  importDrafts: async (body: ImportNotificationTemplateDraftsRequest) => unwrapData<DraftImportReport>(await http.post<DraftImportEnvelope>(`${BASE}/import`, body)),
};

/**
 * Platform tax settings (FE18-07, UO062). PlatformTaxSettingsController.cs at backend fdb3043a.
 * GET /api/v1/platform/tax-settings/admin (settings.view), PUT /api/v1/platform/tax-settings (settings.update).
 */
export interface AdminTaxSettings {
  vatEnabled: boolean;
  /** What new orders actually apply: false while VAT is off or the effective date is in the future. */
  effectiveVatEnabled: boolean;
  vatRatePercent: number;
  stockoutTrn: string;
  vatEffectiveFromUtc: string | null;
  version: number;
  updatedAtUtc: string | null;
}

export interface UpdateTaxSettingsRequest {
  vatEnabled: boolean;
  /** 0–100 */
  vatRatePercent: number;
  /** max 64 */
  stockoutTrn: string | null;
  vatEffectiveFromUtc: string | null;
  expectedVersion: number;
}

export type TaxSettingsErrorCode = "SETTING_NOT_FOUND" | "TAX_CONFIGURATION_INVALID" | "TAX_TRN_INVALID" | "TAX_EFFECTIVE_DATE_REQUIRED" | "VERSION_CONFLICT";

/**
 * Listing document types (BE-2): the backend stores DATASHEET, CATALOGUE, CERTIFICATE, TEST_REPORT, WARRANTY_CARD or
 * OTHER and still accepts older labels ("Datasheet", "MSDS", "Brochure"…), which it maps the same way as below.
 */
export const LISTING_DOCUMENT_TYPES = [
  { code: "DATASHEET", label: "Datasheet" },
  { code: "CATALOGUE", label: "Catalogue" },
  { code: "CERTIFICATE", label: "Certificate" },
  { code: "TEST_REPORT", label: "Test report" },
  { code: "WARRANTY_CARD", label: "Warranty card" },
  { code: "OTHER", label: "Other" },
] as const;
export type ListingDocumentCode = (typeof LISTING_DOCUMENT_TYPES)[number]["code"];

// The backend's ListingDocumentTypeHelper normalisation map.
const ALIASES: Record<string, ListingDocumentCode> = {
  DATASHEET: "DATASHEET", DATA_SHEET: "DATASHEET", TECHNICAL_DATASHEET: "DATASHEET", TECHNICAL_DATA_SHEET: "DATASHEET", PRODUCT_DATASHEET: "DATASHEET",
  SPEC_SHEET: "DATASHEET", SPECIFICATION: "DATASHEET", SAFETY_DATA_SHEET: "DATASHEET", SDS: "DATASHEET", MSDS: "DATASHEET",
  CATALOGUE: "CATALOGUE", CATALOG: "CATALOGUE", PRODUCT_CATALOGUE: "CATALOGUE", PRODUCT_CATALOG: "CATALOGUE", BROCHURE: "CATALOGUE",
  CERTIFICATE: "CERTIFICATE", CERT: "CERTIFICATE", CERTIFICATION: "CERTIFICATE", COMPLIANCE_CERTIFICATE: "CERTIFICATE", QUALITY_CERTIFICATE: "CERTIFICATE",
  CE_CERTIFICATE: "CERTIFICATE", ISO_CERTIFICATE: "CERTIFICATE", TEST_CERTIFICATE: "CERTIFICATE",
  TEST_REPORT: "TEST_REPORT", MILL_TEST_REPORT: "TEST_REPORT", LAB_REPORT: "TEST_REPORT", INSPECTION_REPORT: "TEST_REPORT",
  WARRANTY_CARD: "WARRANTY_CARD", WARRANTY: "WARRANTY_CARD",
  OTHER: "OTHER", MANUAL: "OTHER", USER_MANUAL: "OTHER", INVOICE: "OTHER",
};

/** Any stored value (code or older label) → its code; unknown values count as OTHER, like the backend. */
export function documentTypeCode(documentType: string | null | undefined): ListingDocumentCode | null {
  const key = (documentType ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_").replace(/_+/g, "_");
  if (!key) return null;
  return ALIASES[key] ?? "OTHER";
}

/** "TEST_REPORT" → "Test report"; no type → "Document". */
export function documentTypeLabel(documentType: string | null | undefined): string {
  const code = documentTypeCode(documentType);
  return LISTING_DOCUMENT_TYPES.find((t) => t.code === code)?.label ?? "Document";
}

/** Datasheet / catalogue attachments, the "Datasheet/Catalogue" row of the specification sheet. */
export function isDatasheet(documentType: string | null | undefined): boolean {
  const code = documentTypeCode(documentType);
  return code === "DATASHEET" || code === "CATALOGUE";
}

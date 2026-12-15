/**
 * How the admin panel names a buyer or seller: the registered company (legal) name first,
 * then the trading/display name, and the person's own name only when there is no company.
 * Admins recognise companies; trading names are sometimes typed as a person's name.
 */
export interface CompanyNameParts {
  legalName?: string | null;
  tradingName?: string | null;
  displayName?: string | null;
  fullName?: string | null;
}

export function companyName(p: CompanyNameParts | null | undefined, fallback = ""): string {
  if (!p) return fallback;
  return p.legalName?.trim() || p.tradingName?.trim() || p.displayName?.trim() || p.fullName?.trim() || fallback;
}

/** The other company name (trading vs legal) when it adds something, for a subtitle. */
export function otherCompanyName(p: CompanyNameParts | null | undefined): string | null {
  if (!p) return null;
  const main = companyName(p).toLowerCase();
  const alt = p.tradingName?.trim() || p.displayName?.trim();
  return alt && alt.toLowerCase() !== main ? alt : null;
}

import { useQuery } from "@tanstack/react-query";
import { catalogService } from "@/services/catalog.service";

export interface CatalogNames {
  attribute: (id: string | null | undefined) => string | undefined;
  brand: (id: string | null | undefined) => string | undefined;
  condition: (id: string | null | undefined) => string | undefined;
  grade: (id: string | null | undefined) => string | undefined;
  unit: (id: string | null | undefined) => string | undefined;
  category: (id: string | null | undefined) => string | undefined;
}

const STALE = 10 * 60_000;

function useNameMap<T>(key: string, load: (signal: AbortSignal) => Promise<T[]>, id: (x: T) => string, name: (x: T) => string) {
  const q = useQuery({
    queryKey: ["catalog-names", key],
    queryFn: async ({ signal }) => new Map((await load(signal)).map((x) => [id(x), name(x)])),
    staleTime: STALE,
    retry: false,
  });
  const map = q.data;
  return (v: string | null | undefined) => (v && map ? map.get(v) : undefined);
}

/**
 * Names for the catalog IDs on a listing version (brand, condition, grade, unit, attribute definition).
 * The moderation API returns only IDs, so we resolve them from the admin catalog lists. If a lookup fails or an
 * ID isn't found (e.g. a deactivated item missing from the list), callers fall back to showing the ID.
 */
export function useCatalogNames(): CatalogNames {
  return {
    attribute: useNameMap("attributes", (s) => catalogService.attributes(s), (a) => a.attributeDefinitionId, (a) => a.name),
    brand: useNameMap("brands", (s) => catalogService.brands(s), (b) => b.brandId, (b) => b.name),
    condition: useNameMap("conditions", (s) => catalogService.conditions(s), (c) => c.conditionId, (c) => c.name),
    grade: useNameMap("grades", (s) => catalogService.grades(s), (g) => g.gradeId, (g) => g.name),
    unit: useNameMap("units", (s) => catalogService.units(s), (u) => u.unitId, (u) => (u.symbol && u.symbol !== u.name ? `${u.name} (${u.symbol})` : u.name)),
    category: useNameMap("categories", (s) => catalogService.categories({}, s), (c) => c.categoryId, (c) => c.name),
  };
}

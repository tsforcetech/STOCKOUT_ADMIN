import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DownloadSimpleIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Badge, Checkbox } from "@/components/ui/misc";
import { FormField } from "@/components/forms/form-field";
import { isApiError } from "@/lib/api/errors";
import { downloadCsv, toCsv } from "@/lib/utils/csv";
import { formatNumber } from "@/lib/utils/format";
import { newId } from "@/lib/utils/id";
import type { AdminBulkEditRowOutcome, AdminListingDetailResponse } from "@/api/types/admin-listing-edit";
import { adminListingKeys, adminListingsService, catalogSchemaService } from "@/services/admin-listings.service";
import { useBrandsQuery, useCategoriesQuery, useConditionsQuery, useGradesQuery, useUnitsQuery } from "@/features/catalog/lib/queries";
import { Notice } from "../shared";
import { listingKeys } from "../queries";
import { RESULT, listingEditMessage } from "../edit-listing";
import { COLUMNS, DETAIL_PREFIX, MAX_ROWS, SHEET_NAME, describeChanges, detailHint, makeLookup, mapLimit, parseSheet, planRow, toRow, type Cell, type Lookups, type RowChanges, type Schema, type SheetRow } from "./sheet";

/** Requests in flight at once, for reading listings and for saving them. */
const PARALLEL = 3;
/** Server limit for export and bulk-edit-rows. */
const EXPORT_LIMIT = 1000;

function useLookups(enabled: boolean): { lookups: Lookups; ready: boolean } {
  const brands = useBrandsQuery(enabled);
  const conditions = useConditionsQuery(enabled);
  const grades = useGradesQuery(enabled);
  const units = useUnitsQuery(enabled);
  const lookups = React.useMemo<Lookups>(
    () => ({
      brand: makeLookup((brands.data ?? []).map((b) => ({ id: b.brandId, name: b.name }))),
      condition: makeLookup((conditions.data ?? []).map((c) => ({ id: c.conditionId, name: c.name }))),
      grade: makeLookup((grades.data ?? []).map((g) => ({ id: g.gradeId, name: g.name }))),
      unit: makeLookup(
        (units.data ?? []).map((u) => ({
          id: u.unitId,
          name: u.symbol && u.symbol !== u.name ? `${u.name} (${u.symbol})` : u.name,
          aliases: [u.name, u.symbol],
        })),
      ),
    }),
    [brands.data, conditions.data, grades.data, units.data],
  );
  // A failed catalog list doesn't block: names then show as IDs and unknown names are reported per row.
  const settled = [brands, conditions, grades, units].every((q) => !q.isLoading);
  return { lookups, ready: settled };
}

type RowState =
  | { kind: "error"; messages: string[] }
  | { kind: "missing" }
  | { kind: "same" }
  | { kind: "stale"; changes: string[] }
  | { kind: "ready"; changes: string[]; body: RowChanges; rowVersion: string }
  | { kind: "saved"; changes: string[]; message: string }
  | { kind: "failed"; changes: string[]; message: string };

interface ReviewRow {
  row: SheetRow;
  listingNumber: string;
  title: string;
  state: RowState;
}

const STATE_LABEL: Record<RowState["kind"], { label: string; tone: "success" | "warning" | "danger" | "neutral" | "info" }> = {
  ready: { label: "Will update", tone: "info" },
  same: { label: "No change", tone: "neutral" },
  stale: { label: "Changed since download", tone: "warning" },
  missing: { label: "Not found", tone: "danger" },
  error: { label: "Needs correction", tone: "danger" },
  saved: { label: "Updated", tone: "success" },
  failed: { label: "Not updated", tone: "danger" },
};

/** FileReader rather than file.arrayBuffer(), which older browsers (and jsdom) lack. */
function readBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(new Error("The file couldn't be read."));
    r.readAsArrayBuffer(file);
  });
}

async function readXlsx(file: File): Promise<Cell[][]> {
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Upload the .xlsx file you downloaded from here (Excel workbook).");
  const { default: readExcelFile } = await import("read-excel-file/universal");
  const sheets = (await readExcelFile(await readBuffer(file))) as Array<{ sheet: string; data: Cell[][] }>;
  const sheet = sheets.find((s) => s.sheet.trim().toLowerCase() === SHEET_NAME.toLowerCase()) ?? sheets[0];
  if (!sheet) throw new Error("The file has no sheets.");
  return sheet.data;
}

/** A category detail column in the download: its attribute, and which categories of the sheet have it. */
interface DetailColumn {
  name: string;
  def: Schema[number];
  categories: Set<string>;
}

async function writeXlsx(rows: Cell[][], detailCols: DetailColumn[], categoryName: (id: string) => string): Promise<Blob> {
  const { default: writeExcelFile } = await import("write-excel-file/universal");
  const head = [
    ...COLUMNS.map((c) => ({ value: c.header, fontWeight: "bold" as const, backgroundColor: c.locked ? "#E5E7EB" : "#DCFCE7" })),
    ...detailCols.map((c) => ({ value: `${DETAIL_PREFIX}${c.name}`, fontWeight: "bold" as const, backgroundColor: "#DBEAFE" })),
  ];
  const body = rows.map((r) =>
    r.map((v, i) => {
      const col = COLUMNS[i];
      return v == null ? null : { value: v as string | number, wrap: col?.key === "description" || col?.key === "keyFeatures", ...(col?.locked ? { backgroundColor: "#F3F4F6" } : {}) };
    }),
  );
  const help: Cell[][] = [
    ["How to fill the Listings sheet"],
    ["Green columns: listing fields. Grey columns identify the listing: don't change them. Blue “Detail:” columns are category details."],
    ["Empty cells clear optional fields. To leave a field as it is, keep its value or delete the whole column."],
    ["To set a detail that has no column, add a column headed “Detail: <name>” using the detail's name from Catalog. Details can only be set on listings whose category has them."],
    [null],
    ["Detail", "What to write", "Categories that have it", "Required"],
    ...detailCols.map((c) => [c.name, detailHint(c.def), [...c.categories].map(categoryName).join(", "), c.def.isRequired ? "Yes" : "No"]),
  ];
  const helpData = help.map((r, i) => r.map((v) => (v == null ? null : { value: v as string, ...(i === 0 || i === 5 ? { fontWeight: "bold" as const } : {}), wrap: true })));
  return writeExcelFile(
    [
      { data: [head, ...body], sheet: SHEET_NAME, columns: [...COLUMNS.map((c) => ({ width: c.width ?? 14 })), ...detailCols.map(() => ({ width: 18 }))], stickyRowsCount: 1 },
      { data: helpData, sheet: "How to fill", columns: [{ width: 28 }, { width: 60 }, { width: 40 }, { width: 10 }] },
    ] as never,
  ).toBlob();
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Excel bulk update. 1) Download the chosen listings as a sheet. 2) Edit it in Excel. 3) Upload: each row is compared
 * with the listing now and the changes are shown. 4) Apply: one admin edit per changed listing, with the reason.
 * Rows changed by someone else after the download are skipped (no blind overwrite); a 409 is reported, not retried.
 */
export function ExcelUpdateDialog({ listingIds, open, onOpenChange }: { listingIds: string[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const qc = useQueryClient();
  const { lookups, ready } = useLookups(open);
  const categories = useCategoriesQuery({}, open);
  const [downloading, setDownloading] = React.useState<{ done: number; total: number } | null>(null);
  const [downloadError, setDownloadError] = React.useState<string | null>(null);
  const [reading, setReading] = React.useState<{ done: number; total: number } | null>(null);
  const [fileErrors, setFileErrors] = React.useState<string[]>([]);
  const [rows, setRows] = React.useState<ReviewRow[] | null>(null);
  const [fileName, setFileName] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [publish, setPublish] = React.useState(true);
  const [applying, setApplying] = React.useState<{ done: number; total: number } | null>(null);
  const [applied, setApplied] = React.useState(false);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const busy = !!downloading || !!reading || !!applying;

  React.useEffect(() => {
    if (!open) {
      setRows(null);
      setFileErrors([]);
      setDownloadError(null);
      setReason("");
      setPublish(true);
      setApplied(false);
      setFileName("");
    }
  }, [open]);

  /** One listing at a time; used only if the export endpoint can't be reached. */
  const fetchOneByOne = async (ids: string[], onProgress: (done: number) => void) => {
    let done = 0;
    return mapLimit(ids, PARALLEL, async (id) => {
      try {
        const d = await qc.fetchQuery({ queryKey: adminListingKeys.detail(id), queryFn: ({ signal }) => adminListingsService.detail(id, signal), staleTime: 0 });
        return { id, d, error: null as unknown };
      } catch (error) {
        return { id, d: null as AdminListingDetailResponse | null, error };
      } finally {
        onProgress(++done);
      }
    });
  };

  /**
   * FE18-01: reads all listings with one POST /api/v1/admin/listings/export (up to 1000 per call) instead of one GET per
   * listing. Listings the export doesn't return are reported as not found. Falls back to single reads if export fails.
   */
  const fetchDetails = async (ids: string[], onProgress: (done: number) => void) => {
    try {
      const found = new Map<string, AdminListingDetailResponse>();
      for (let i = 0; i < ids.length; i += EXPORT_LIMIT) {
        const res = await adminListingsService.exportListings(ids.slice(i, i + EXPORT_LIMIT));
        for (const d of res.items ?? []) found.set(d.listingId, d);
        onProgress(Math.min(ids.length, i + EXPORT_LIMIT));
      }
      return ids.map((id) => ({ id, d: found.get(id) ?? null, error: null as unknown }));
    } catch {
      return fetchOneByOne(ids, onProgress);
    }
  };

  /** Category details for each category, keyed by category id (null = couldn't be loaded). */
  const fetchSchemas = async (categoryIds: string[]) => {
    const ids = [...new Set(categoryIds.filter(Boolean))];
    const schemas = await mapLimit(ids, PARALLEL, async (id) => {
      try {
        return await qc.fetchQuery({ queryKey: adminListingKeys.categoryAttributes(id), queryFn: ({ signal }) => catalogSchemaService.attributes(id, signal), staleTime: 10 * 60_000 });
      } catch {
        return null;
      }
    });
    return new Map<string, Schema | null>(ids.map((id, i) => [id, schemas[i]]));
  };
  const categoryOf = (d: AdminListingDetailResponse) => (d.currentDraftVersion ?? d.publishedVersion)?.categoryId ?? "";

  const download = async () => {
    setDownloadError(null);
    setDownloading({ done: 0, total: listingIds.length });
    try {
      const results = await fetchDetails(listingIds, (done) => setDownloading({ done, total: listingIds.length }));
      const listings = results.filter((r) => r.d).map((r) => r.d!);
      const failed = results.filter((r) => !r.d).length;
      if (!listings.length) throw new Error("None of the selected listings could be read. Try again.");
      // One "Detail:" column per category detail of the listings' categories, in each category's display order.
      const schemas = await fetchSchemas(listings.map(categoryOf));
      const cols = new Map<string, DetailColumn>();
      for (const [categoryId, schema] of schemas)
        for (const def of [...(schema ?? [])].sort((a, b) => a.displayOrder - b.displayOrder)) {
          const key = def.name.trim().toLowerCase();
          const col = cols.get(key) ?? { name: def.name, def, categories: new Set<string>() };
          col.categories.add(categoryId);
          cols.set(key, col);
        }
      const detailCols = [...cols.values()];
      const rows = listings.map((d) => toRow(d, lookups, detailCols.map((c) => c.name), schemas.get(categoryOf(d)) ?? []));
      saveBlob(await writeXlsx(rows, detailCols, (id) => categories.data?.find((c) => c.categoryId === id)?.name ?? id), `stockout-listings-update-${today()}.xlsx`);
      const missing = [...schemas.values()].filter((x) => x === null).length;
      if (missing) setDownloadError(`Category details of ${missing} categor${missing === 1 ? "y" : "ies"} couldn't be loaded, so those columns may be missing.`);
      if (failed) setDownloadError(`${failed} listing${failed === 1 ? "" : "s"} couldn't be read and ${failed === 1 ? "isn't" : "aren't"} in the sheet.`);
    } catch (e) {
      setDownloadError(e instanceof Error ? e.message : "The sheet couldn't be created.");
    } finally {
      setDownloading(null);
    }
  };

  const upload = async (file: File) => {
    setRows(null);
    setApplied(false);
    setFileErrors([]);
    setFileName(file.name);
    try {
      const parsed = parseSheet(await readXlsx(file));
      setFileErrors(parsed.errors);
      if (!parsed.rows.length || parsed.rows.length > MAX_ROWS) return;
      setReading({ done: 0, total: parsed.rows.length });
      const details = await fetchDetails(
        parsed.rows.map((r) => r.listingId),
        (done) => setReading({ done, total: parsed.rows.length }),
      );
      const schemas = parsed.detailColumns.length ? await fetchSchemas(details.map((x) => (x.d ? categoryOf(x.d) : ""))) : new Map<string, Schema | null>();
      // A detail column that matches no category detail of any listing in the file is reported once and ignored.
      const known = (name: string) => [...schemas.values()].some((sc) => sc?.some((def) => [def.name, def.code].some((n) => n.trim().toLowerCase() === name.trim().toLowerCase())));
      const allLoaded = [...schemas.values()].every((x) => x !== null);
      const unknown = allLoaded ? parsed.detailColumns.filter((n) => !known(n)) : [];
      if (unknown.length)
        setFileErrors((errs) => [
          ...errs,
          ...unknown.map((n) => `Column “${n}” isn't a category detail of these listings, so it was ignored. Use the detail's name as it appears in Catalog (see the “How to fill” sheet), or add the detail to the category in Catalog first.`),
        ]);
      for (const r of parsed.rows) for (const n of unknown) delete r.details[n];
      setRows(
        parsed.rows.map((row, i): ReviewRow => {
          const d = details[i].d;
          if (!d) return { row, listingNumber: "", title: "", state: { kind: "missing" } };
          const base = { row, listingNumber: d.listingNumber, title: (d.currentDraftVersion ?? d.publishedVersion)?.title ?? "" };
          const schema = parsed.detailColumns.length ? (schemas.get(categoryOf(d)) ?? null) : [];
          const plan = planRow(d, row, lookups, schema);
          if (plan.errors.length) return { ...base, state: { kind: "error", messages: plan.errors } };
          if (!Object.keys(plan.changes).length) return { ...base, state: { kind: "same" } };
          const changes = describeChanges(d, plan.changes, lookups, schema ?? []);
          // Someone (seller or admin) changed the listing after the download: skip rather than overwrite their change.
          if (row.version && row.version !== d.rowVersion) return { ...base, state: { kind: "stale", changes } };
          return { ...base, state: { kind: "ready", changes, body: plan.changes, rowVersion: d.rowVersion } };
        }),
      );
    } catch (e) {
      setFileErrors([e instanceof Error ? e.message : "The file couldn't be read."]);
    } finally {
      setReading(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const ready_ = rows?.filter((r) => r.state.kind === "ready") ?? [];

  /**
   * FE18-01 (LC11): one POST /api/v1/admin/listings/bulk-edit-rows preview (dryRun) for all changed rows, then the
   * identical rows are confirmed with the preview token and one idempotency key. Rows the preview rejects are kept as
   * failed with the server's reason; if some fail, the rest are previewed again so the confirmed payload matches.
   */
  const apply = async () => {
    if (!rows || !ready_.length || !reason.trim()) return;
    const total = ready_.length;
    setApplying({ done: 0, total });
    const next = [...rows];
    const indexOf = new Map(rows.map((r, i) => [r.row.listingId, i]));
    const fail = (listingId: string, message: string) => {
      const i = indexOf.get(listingId);
      if (i == null) return;
      const s = next[i].state as Extract<RowState, { kind: "ready" }>;
      next[i] = { ...next[i], state: { kind: "failed", changes: s.changes, message } };
    };
    const outcomeMessage = (o: AdminBulkEditRowOutcome) =>
      o.code === "VERSION_CONFLICT"
        ? "Someone changed this listing while the update ran. Download the sheet again for this listing."
        : [o.message || o.code || "Not saved.", ...Object.entries(o.fieldErrors ?? {}).map(([f, m]) => `${f}: ${m}`)].join(" ");
    const build = (list: ReviewRow[]) => ({
      reason: reason.trim(),
      publishIfEligible: publish,
      rows: list.map((r) => {
        const s = r.state as Extract<RowState, { kind: "ready" }>;
        return { listingId: r.row.listingId, rowVersion: s.rowVersion, changes: s.body };
      }),
    });
    try {
      for (let c = 0; c < ready_.length; c += EXPORT_LIMIT) {
        let batch = ready_.slice(c, c + EXPORT_LIMIT);
        let preview = await adminListingsService.bulkEditRows({ ...build(batch), dryRun: true, previewToken: null });
        const rejected = preview.items.filter((o) => o.outcome !== "done");
        if (rejected.length) {
          for (const o of rejected) fail(o.listingId, outcomeMessage(o));
          const bad = new Set(rejected.map((o) => o.listingId));
          batch = batch.filter((r) => !bad.has(r.row.listingId));
          if (batch.length) preview = await adminListingsService.bulkEditRows({ ...build(batch), dryRun: true, previewToken: null });
        }
        if (batch.length) {
          const res = await adminListingsService.bulkEditRows({ ...build(batch), dryRun: false, previewToken: preview.previewToken }, `admin_lst_rows_${newId()}`);
          const byId = new Map(res.items.map((o) => [o.listingId, o]));
          for (const r of batch) {
            const o = byId.get(r.row.listingId);
            const i = indexOf.get(r.row.listingId)!;
            const s = r.state as Extract<RowState, { kind: "ready" }>;
            if (o && o.outcome === "done") {
              const blocker = publish && o.publicationBlockers?.length ? ` Not published: ${o.publicationBlockers[0]}` : "";
              next[i] = { ...r, state: { kind: "saved", changes: s.changes, message: (RESULT[o.resultingState ?? ""] ?? o.message ?? "Saved.") + blocker } };
            } else fail(r.row.listingId, o ? outcomeMessage(o) : "No result returned for this listing. Refresh and check it.");
          }
        }
        setApplying({ done: Math.min(total, c + EXPORT_LIMIT), total });
        setRows([...next]);
      }
    } catch (e) {
      const message = isApiError(e) && e.status === 409 ? "The update conflicted with another change. Download the sheet again and retry." : listingEditMessage(e);
      for (const r of ready_) if (next[indexOf.get(r.row.listingId)!].state.kind === "ready") fail(r.row.listingId, message);
      setRows([...next]);
    }
    setApplying(null);
    setApplied(true);
    await qc.invalidateQueries({ queryKey: listingKeys.all });
  };

  const downloadReport = () => {
    if (!rows) return;
    const csv = toCsv(rows, [
      { header: "Excel row", value: (r) => r.row.rowNumber },
      { header: "Listing number", value: (r) => r.listingNumber },
      { header: "Title", value: (r) => r.title },
      { header: "Result", value: (r) => STATE_LABEL[r.state.kind].label },
      { header: "Changes", value: (r) => ("changes" in r.state ? r.state.changes.join("\n") : "") },
      { header: "Details", value: (r) => ("message" in r.state ? r.state.message : "messages" in r.state ? r.state.messages.join("\n") : r.state.kind === "stale" ? "Changed after the download; not updated. Download the sheet again." : "") },
    ]);
    downloadCsv(`stockout-listings-update-result-${today()}.csv`, csv);
  };

  const counts = (rows ?? []).reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.state.kind]: (acc[r.state.kind] ?? 0) + 1 }), {});

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        size="xl"
        title="Update listings from Excel"
        description="Download the listings, change any cells in Excel, then upload the file. You see every change before anything is saved."
        footer={
          applied ? (
            <>
              <Button variant="secondary" onClick={downloadReport}>
                <DownloadSimpleIcon /> Download result
              </Button>
              <Button onClick={() => onOpenChange(false)}>Close</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button variant="action" loading={!!applying} disabled={!ready_.length || !reason.trim() || busy} onClick={() => void apply()}>
                {ready_.length ? `Update ${formatNumber(ready_.length)} listing${ready_.length === 1 ? "" : "s"}` : "Update listings"}
              </Button>
            </>
          )
        }
      >
        <div className="space-y-5">
          <section className="space-y-2">
            <h3 className="font-heading text-sm font-bold text-foreground">1. Download</h3>
            <p className="text-sm text-muted-foreground">
              {listingIds.length
                ? `${formatNumber(listingIds.length)} listing${listingIds.length === 1 ? "" : "s"} selected. The sheet has their current title, description, key features, brand, condition, grade, unit, price, stock, size, delivery options, location and expiry.`
                : "Select listings in the table first (tick the boxes, or select all on the page)."}{" "}
              Grey columns identify the listing: don't change them. Blue “Detail:” columns are category details such as Warranty; the “How to fill” sheet lists what each accepts. Category and photos stay in the Edit window.
            </p>
            <Button variant="secondary" size="sm" disabled={!listingIds.length || busy || !ready} loading={!!downloading} onClick={() => void download()}>
              <DownloadSimpleIcon /> {downloading ? `Reading ${downloading.done} of ${downloading.total}…` : "Download Excel"}
            </Button>
            {downloadError && <Notice tone="warning">{downloadError}</Notice>}
          </section>

          <section className="space-y-2 border-t border-border pt-4">
            <h3 className="font-heading text-sm font-bold text-foreground">2. Upload the edited file</h3>
            <p className="text-sm text-muted-foreground">Up to {MAX_ROWS} listings per file. Empty cells clear optional fields; to leave a field as it is, keep its value or remove the whole column.</p>
            <input
              ref={fileInput}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              aria-label="Upload edited Excel file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
              }}
            />
            <Button variant="secondary" size="sm" disabled={busy || !ready || applied} loading={!!reading} onClick={() => fileInput.current?.click()}>
              <UploadSimpleIcon /> {reading ? `Checking ${reading.done} of ${reading.total}…` : fileName ? "Upload another file" : "Upload Excel"}
            </Button>
            {fileName && !reading && <p className="text-xs text-muted-foreground">{fileName}</p>}
            {fileErrors.length > 0 && (
              <Notice tone="danger" title="Check the file">
                <ul className="list-disc space-y-0.5 pl-5">
                  {fileErrors.slice(0, 10).map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                  {fileErrors.length > 10 && <li>…and {fileErrors.length - 10} more.</li>}
                </ul>
              </Notice>
            )}
          </section>

          {rows && (
            <section className="space-y-3 border-t border-border pt-4">
              <h3 className="font-heading text-sm font-bold text-foreground">3. Review {applied ? "the result" : "the changes"}</h3>
              <div className="flex flex-wrap gap-2 text-xs" aria-label="Summary">
                {(Object.keys(STATE_LABEL) as RowState["kind"][])
                  .filter((k) => counts[k])
                  .map((k) => (
                    <Badge key={k} tone={STATE_LABEL[k].tone}>
                      {STATE_LABEL[k].label}: {counts[k]}
                    </Badge>
                  ))}
              </div>
              {applying && (
                <div className="space-y-1" role="status">
                  <p className="text-sm">
                    Updating {applying.done} of {applying.total}…
                  </p>
                  <div className="h-2 overflow-hidden rounded bg-surface-muted">
                    <div className="h-full bg-primary transition-all" style={{ width: `${(applying.done / Math.max(applying.total, 1)) * 100}%` }} />
                  </div>
                </div>
              )}
              <div className="max-h-[45vh] overflow-auto rounded-md border border-border">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Changes per listing</caption>
                  <thead className="sticky top-0 bg-surface-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Row</th>
                      <th className="px-3 py-2 font-medium">Listing</th>
                      <th className="px-3 py-2 font-medium">Result</th>
                      <th className="px-3 py-2 font-medium">Changes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const s = r.state;
                      return (
                        <tr key={r.row.listingId} className="border-t border-border align-top">
                          <td className="px-3 py-2 tabular-nums text-muted-foreground">{r.row.rowNumber}</td>
                          <td className="px-3 py-2">
                            <div className="font-mono text-xs">{r.listingNumber || r.row.listingId}</div>
                            <div className="max-w-56 truncate text-xs text-muted-foreground">{r.title}</div>
                          </td>
                          <td className="px-3 py-2">
                            <Badge tone={STATE_LABEL[s.kind].tone}>{STATE_LABEL[s.kind].label}</Badge>
                          </td>
                          <td className="px-3 py-2 text-xs">
                            {"changes" in s && (
                              <ul className="space-y-0.5">
                                {s.changes.map((c) => (
                                  <li key={c} className="break-words">
                                    {c}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {s.kind === "error" && (
                              <ul className="space-y-0.5 text-danger">
                                {s.messages.map((m) => (
                                  <li key={m}>{m}</li>
                                ))}
                              </ul>
                            )}
                            {s.kind === "missing" && <span className="text-danger">This listing couldn't be found or read.</span>}
                            {s.kind === "stale" && <p className="mt-1 text-warning">Changed after you downloaded the sheet, so it won't be updated. Download the sheet again for this listing.</p>}
                            {(s.kind === "saved" || s.kind === "failed") && <p className={s.kind === "failed" ? "mt-1 text-danger" : "mt-1 text-muted-foreground"}>{s.message}</p>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!applied && ready_.length > 0 && (
                <div className="space-y-3">
                  <FormField label="Reason" htmlFor="xlsx-reason" required hint="Saved in each listing's history. The sellers are notified.">
                    <Textarea id="xlsx-reason" rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
                  </FormField>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={publish} onCheckedChange={(v) => setPublish(v === true)} aria-label="Publish if eligible" />
                    Publish straight away (admin changes go live without the seller once the backend supports it)
                  </label>
                  <p className="rounded-md bg-surface-muted px-3 py-2 text-xs text-muted-foreground">
                    Stock changes apply directly. Any other change is saved as a draft update: buyers keep seeing the live listing until the seller submits the update and you approve and publish it. Each row's result says what happened.
                  </p>
                </div>
              )}
              {applied && <Notice>Done. Download the result to keep a record, or fix the rows marked “Not updated” in Excel and upload again.</Notice>}
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ReportsPage, { zeroResultsCsv } from "../reports-page";
import { renderWithApp } from "@/test/render";
import { mockFetch } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

const item = (queryText: string, searchCount: number) => ({ queryText, searchCount, firstSeenAtUtc: "2026-12-12T05:47:55Z", lastSeenAtUtc: "2026-12-22T05:50:55Z" });

describe("reports: searched but not found", () => {
  it("shows the server's unmatched searches, most searched first, and reloads for another period", async () => {
    const asked: string[] = [];
    mockFetch([
      {
        method: "GET",
        path: "/api/v1/admin/search/analytics/zero-results",
        respond: (r) => (asked.push(r.url.searchParams.get("days") ?? ""), { body: { items: [item("schneider", 13), item("manlifts", 8)], totalTrackedQueries: 2, totalZeroResultSearches: 21 } }),
      },
    ]);
    renderWithApp([{ path: "/reports", element: <ReportsPage /> }], "/reports");
    const table = await screen.findByRole("table");
    expect(within(table).getByText("schneider")).toBeInTheDocument();
    expect(screen.getByText("21")).toBeInTheDocument();
    expect(screen.getByText("13 searches")).toBeInTheDocument();
    expect(asked[0]).toBe("30");
    await userEvent.click(screen.getByRole("combobox", { name: "Period" }));
    await userEvent.click(await screen.findByRole("option", { name: "Last 90 days" }));
    await vi.waitFor(() => expect(asked).toContain("90"));
  });

  it("CSV keeps commas and quotes in search terms intact", () => {
    const csv = zeroResultsCsv([item('cable, "3 core"', 2)]);
    expect(csv.split("\n")[1]).toBe('"cable, ""3 core""",2,2026-12-12T05:47:55Z,2026-12-22T05:50:55Z');
  });
});

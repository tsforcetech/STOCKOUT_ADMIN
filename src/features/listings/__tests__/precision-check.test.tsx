import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PrecisionCheckButton } from "../precision-check";
import { renderWithApp } from "@/test/render";
import { mockFetch } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

describe("Unit precision check (FE18 LC12)", () => {
  it("lists affected quantities read-only and never writes", async () => {
    const { calls } = mockFetch([
      {
        method: "GET",
        path: "/api/v1/admin/listings/precision-corrections/preview",
        respond: () => ({ body: { success: true, data: { totalInspected: 12, affectedCount: 1, items: [{ listingId: "l-1", listingVersionId: "v", field: "stockQuantity", beforeValue: 10.555, afterValue: 10.56, allowedPrecision: 2, rowVersion: "x" }] } } }),
      },
    ]);
    renderWithApp([{ path: "/", element: <PrecisionCheckButton /> }], "/");
    await userEvent.click(await screen.findByRole("button", { name: /Unit precision check/ }));
    expect(await screen.findByTestId("precision-summary")).toHaveTextContent("12 listings checked · 1 needs a correction.");
    const table = screen.getByRole("table", { name: "Precision corrections" });
    expect(within(table).getByText("10.555")).toBeInTheDocument();
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });
});

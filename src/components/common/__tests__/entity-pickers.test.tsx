import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { SellerFilter, LinkedFilterChip } from "../entity-pickers";
import { renderWithApp } from "@/test/render";
import { mockFetch } from "@/test/http";

describe("entity pickers", () => {
  it("lists sellers by name and keeps the seller ID as the value", async () => {
    mockFetch([
      {
        method: "GET",
        path: "/api/v1/admin/marketplace/sellers",
        respond: () => ({ body: { data: [{ sellerId: "11111111-1111-4111-8111-111111111111", email: "a@x.com", legalName: "Zeta LLC", displayName: null }, { sellerId: "22222222-2222-4222-8222-222222222222", email: "b@x.com", legalName: "Alpha Trading", displayName: "Alpha" }] } }),
      },
    ]);
    const { container } = renderWithApp([{ path: "/", element: <SellerFilter value="" onChange={() => {}} /> }], "/");
    await waitFor(() => expect(container.querySelector("select")).not.toBeNull());
    const select = container.querySelector("select") as HTMLSelectElement;
    await waitFor(() => expect(select.querySelectorAll("option").length).toBe(3));
    const opts = [...select.querySelectorAll("option")].map((o) => [o.value, o.textContent]);
    expect(opts[1]).toEqual(["22222222-2222-4222-8222-222222222222", "Alpha Trading"]);
    expect(opts[2]).toEqual(["11111111-1111-4111-8111-111111111111", "Zeta LLC"]);
  });

  it("shows a linked filter as a removable chip", async () => {
    const clear = vi.fn();
    renderWithApp([{ path: "/", element: <LinkedFilterChip label="Listing" value="5b9d84de-a381-4c50-8f25-956a2598d5c2" onClear={clear} /> }], "/");
    expect(screen.getByText("5B9D84DE")).toBeInTheDocument();
    screen.getByRole("button", { name: "Remove listing filter" }).click();
    expect(clear).toHaveBeenCalled();
  });
});

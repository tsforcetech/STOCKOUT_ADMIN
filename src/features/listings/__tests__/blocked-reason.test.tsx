import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { BlockedReason } from "../bulk-edit";

const item = (validationErrors: Array<{ field?: string; code?: string; message?: string }>) => ({ validationErrors }) as never;

describe("bulk edit: why a listing can't be changed", () => {
  it("explains a legacy listing published without a city, once, with the pencil fix", () => {
    render(
      <MemoryRouter>
        <BlockedReason
          item={item([
            { field: "location", code: "MARKETPLACE_LISTING_LOCATION_INVALID", message: "Location requires countryCode, stateOrEmirate, and city." },
            { field: "attributes[a]", code: "ATTRIBUTE_REQUIRED", message: "Attribute is required." },
            { field: "attributes[b]", code: "ATTRIBUTE_REQUIRED", message: "Attribute is required." },
          ])}
          categoryId="cat-1"
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Published without a city/)).toBeInTheDocument();
    expect(screen.queryByText(/Location requires countryCode/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/required detail this listing hasn't filled in/)).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Open category attributes" })).toHaveAttribute("href", "/catalog/categories/cat-1?tab=attributes");
  });
});

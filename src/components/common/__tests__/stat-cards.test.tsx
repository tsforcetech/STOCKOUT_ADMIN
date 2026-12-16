import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { StatCards } from "../stat-cards";

describe("StatCards", () => {
  it("renders a button for onClick, a link for to, and a plain box otherwise", async () => {
    const onClick = vi.fn();
    render(
      <MemoryRouter>
        <StatCards
          items={[
            { label: "Pending", value: 3, onClick, active: true },
            { label: "Users", value: 5, to: "/team/users" },
            { label: "Ratio", value: "1 / 2" },
            { label: "Blocked", value: 1, onClick, unavailable: "No permission" },
          ]}
        />
      </MemoryRouter>,
    );
    const btn = screen.getByRole("button", { name: /Pending/ });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: /Users/ })).toHaveAttribute("href", "/team/users");
    expect(screen.queryByRole("button", { name: /Ratio/ })).not.toBeInTheDocument();
    // A card that can't show its number is not clickable.
    expect(screen.queryByRole("button", { name: /Blocked/ })).not.toBeInTheDocument();
    expect(screen.getAllByTestId("stat-card")).toHaveLength(2);
  });
});

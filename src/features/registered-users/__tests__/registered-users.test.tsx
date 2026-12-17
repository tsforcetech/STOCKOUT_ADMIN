import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RegisteredUsersPage from "../registered-users-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

const routes = [{ element: <RequireAuth />, children: [{ path: "/registered-users", element: <RegisteredUsersPage /> }] }, { path: "/login", element: <div>login</div> }];
const user = (over: Record<string, unknown> = {}) => ({
  userId: "11111111-1111-4111-8111-111111111111", displayName: "Rashid Ali", email: "rashid@example.com", mobileNumber: "+971500000001",
  emailVerified: false, mobileVerified: false, accountStatus: "PENDING_VERIFICATION", stage: "SIGNED_UP", registeredAtUtc: "2026-12-16T08:00:00Z",
  lastLoginAtUtc: null, buyer: null, sellers: [], isPlatformUser: false, ...over,
});

describe("Registered users", () => {
  it("lists everyone who signed up, including unfinished sign-ups, and filters by stage on the server", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["buyers.view"]),
      {
        method: "GET",
        path: "/api/v1/admin/users",
        respond: ({ url }) => ({
          body: {
            success: true,
            data: {
              items:
                url.searchParams.get("stage") === "PROFILE_IN_PROGRESS"
                  ? [user({ userId: "22222222-2222-4222-8222-222222222222", displayName: "Noura Trading", emailVerified: true, stage: "PROFILE_IN_PROGRESS", accountStatus: "ACTIVE", sellers: [{ sellerId: "s-1", displayName: "Noura Trading LLC", status: "ACTIVE", verificationStatus: "UNVERIFIED", onboardingStatus: "DRAFT" }] })]
                  : [user()],
              totalCount: 1,
              page: 1,
              pageSize: 20,
              stageCounts: { SIGNED_UP: 1, NO_PROFILE: 3, PROFILE_IN_PROGRESS: 1, APPROVED: 5 },
            },
          },
        }),
      },
    ]);
    renderWithApp(routes, "/registered-users");
    const table = await screen.findByRole("table", { name: "Registered users" });
    expect(await within(table).findByText("Rashid Ali")).toBeInTheDocument();
    expect(within(table).getByText("Signed up, not confirmed")).toBeInTheDocument();
    expect(within(table).getByText("Email not confirmed")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /All.*10/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Profile not finished/ }));
    expect(await within(table).findByText("Noura Trading LLC")).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.url.searchParams.get("stage") === "PROFILE_IN_PROGRESS")).toBe(true));
  });

  it("says clearly that the list waits for the backend while the API isn't deployed", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([
      ...sessionRoutes(["sellers.view"]),
      { method: "GET", path: "/api/v1/admin/users", respond: () => ({ status: 404, body: { status: 404, code: "unmatched_gateway_route", title: "Unmatched gateway route" } }) },
    ]);
    renderWithApp(routes, "/registered-users");
    expect(await screen.findByText("Waiting for the backend")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

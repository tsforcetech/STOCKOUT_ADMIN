import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import SettingsPage from "@/features/settings/settings-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";
import { assessSearchHealth } from "../search-health";

afterEach(() => vi.unstubAllGlobals());

const health = (over: Record<string, unknown> = {}) => ({
  lastSuccessfulIndexingAtUtc: "2026-12-19T10:40:50.3178218",
  latestIndexedPublishedAtUtc: "2026-12-17T17:58:51.1233333",
  indexedCount: 378,
  pendingInboxCount: 0,
  oldestPendingInboxCreatedAtUtc: null,
  openFailureCount: 0,
  terminalFailureCount: 0,
  ...over,
});
const now = Date.parse("2026-12-19T11:00:00Z");

describe("Search index health (FE16 SR04/SR05)", () => {
  it("is unknown, not healthy, when nothing loaded or no indexing run is recorded", () => {
    expect(assessSearchHealth(undefined).tone).toBe("unknown");
    expect(assessSearchHealth(health({ lastSuccessfulIndexingAtUtc: null }) as never, now).label).toBe("Unknown");
    expect(assessSearchHealth(health() as never, now).label).toBe("Healthy");
  });

  it("flags an old backlog and terminal failures", () => {
    expect(assessSearchHealth(health({ pendingInboxCount: 399, oldestPendingInboxCreatedAtUtc: "2026-10-20T09:06:15" }) as never, now).tone).toBe("warning");
    expect(assessSearchHealth(health({ terminalFailureCount: 2 }) as never, now).tone).toBe("danger");
  });

  it("renders the counters in Settings > Search index", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([
      ...sessionRoutes(["settings.view"]),
      { method: "GET", path: "/api/v1/platform/settings", respond: () => ({ body: { success: true, data: [] } }) },
      { method: "GET", path: "/api/v1/admin/search/health", respond: () => ({ body: health({ terminalFailureCount: 1 }) }) },
    ]);
    renderWithApp([{ element: <RequireAuth />, children: [{ path: "/settings", element: <SettingsPage /> }] }, { path: "/login", element: <div>login</div> }], "/settings?section=search-index");
    const card = await screen.findByTestId("search-health-card");
    expect(await within(card).findByText("Failing")).toBeInTheDocument();
    expect(within(card).getByText("378")).toBeInTheDocument();
    expect(within(card).getByText(/failed permanently and need backend investigation/)).toBeInTheDocument();
  });
});

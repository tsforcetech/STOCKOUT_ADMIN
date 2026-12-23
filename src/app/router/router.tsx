import { createBrowserRouter, Navigate, type RouteObject } from "react-router";
import { AppLayout } from "@/app/layouts/app-layout";
import { RedirectIfAuthenticated, RequireAuth } from "@/lib/auth/guards";
import { RouteError } from "./route-error";

/** Lazily loads a page module's default export (route-level code splitting). */
const page = (loader: () => Promise<{ default: React.ComponentType }>) => async () => ({ Component: (await loader()).default });

const appRoutes: RouteObject[] = [
  { index: true, lazy: page(() => import("@/features/dashboard/dashboard-page")), handle: { crumb: "Dashboard" } },
  { path: "approvals", lazy: page(() => import("@/features/approvals/approvals-page")), handle: { crumb: "Approvals" } },
  {
    path: "listings",
    handle: { crumb: "Listings" },
    children: [
      { index: true, lazy: page(() => import("@/features/listings/listings-page")) },
      { path: ":listingId/versions/:versionId", lazy: page(() => import("@/features/listings/listing-review-page")), handle: { crumb: "Review" } },
    ],
  },
  {
    path: "catalog",
    handle: { crumb: "Catalog" },
    lazy: page(() => import("@/features/catalog/catalog-layout")),
    children: [
      { index: true, element: <Navigate to="categories" replace /> },
      { path: "categories", lazy: page(() => import("@/features/catalog/categories-page")), handle: { crumb: "Categories" } },
      { path: "categories/:categoryId", lazy: page(() => import("@/features/catalog/category-detail-page")), handle: { crumb: "Category" } },
      { path: "attributes", lazy: page(() => import("@/features/catalog/attributes-page")), handle: { crumb: "Attributes" } },
      { path: "brands", lazy: page(() => import("@/features/catalog/brands-page")), handle: { crumb: "Brands" } },
      { path: "units", lazy: page(() => import("@/features/catalog/units-page")), handle: { crumb: "Units" } },
      { path: "conditions", lazy: page(() => import("@/features/catalog/conditions-page")), handle: { crumb: "Conditions" } },
      { path: "grades", lazy: page(() => import("@/features/catalog/grades-page")), handle: { crumb: "Grades" } },
      { path: "templates", lazy: page(() => import("@/features/catalog/templates-page")), handle: { crumb: "Inspection templates" } },
    ],
  },
  { path: "registered-users", lazy: page(() => import("@/features/registered-users/registered-users-page")), handle: { crumb: "Registered users" } },
  { path: "sellers", lazy: page(() => import("@/features/sellers/sellers-page")), handle: { crumb: "Sellers" } },
  { path: "buyers", lazy: page(() => import("@/features/buyers/buyers-page")), handle: { crumb: "Buyers" } },
  {
    path: "inspections",
    handle: { crumb: "Inspections" },
    children: [
      { index: true, lazy: page(() => import("@/features/inspections/inspections-page")) },
      { path: ":inspectionId", lazy: page(() => import("@/features/inspections/inspection-detail-page")), handle: { crumb: "Inspection" } },
    ],
  },
  {
    path: "corrections",
    handle: { crumb: "Listing corrections" },
    children: [
      { index: true, lazy: page(() => import("@/features/corrections/corrections-page")) },
      { path: ":correctionId", lazy: page(() => import("@/features/corrections/correction-detail-page")), handle: { crumb: "Proposal" } },
    ],
  },
  {
    path: "disputes",
    handle: { crumb: "Inspection disputes" },
    children: [
      { index: true, lazy: page(() => import("@/features/disputes/disputes-page")) },
      { path: ":disputeId", lazy: page(() => import("@/features/disputes/dispute-detail-page")), handle: { crumb: "Dispute" } },
    ],
  },
  { path: "payments", lazy: page(() => import("@/features/payments/payments-page")), handle: { crumb: "Payments & Payouts" } },
  { path: "reports", lazy: page(() => import("@/features/reports/reports-page")), handle: { crumb: "Reports" } },
  { path: "invoices", lazy: page(() => import("@/features/invoices/invoices-page")), handle: { crumb: "Invoices" } },
  {
    path: "delivery",
    handle: { crumb: "Deliveries" },
    children: [
      { index: true, lazy: page(() => import("@/features/delivery/deliveries-page")) },
      { path: ":subOrderId", lazy: page(() => import("@/features/delivery/delivery-detail-page")), handle: { crumb: "Shipment" } },
    ],
  },
  {
    path: "orders",
    handle: { crumb: "Orders" },
    children: [
      { index: true, lazy: page(() => import("@/features/orders/orders-page")) },
      { path: "payments", lazy: page(() => import("@/features/orders/payment-authorizations-page")), handle: { crumb: "Stuck payments" } },
      { path: "claims", lazy: page(() => import("@/features/orders/claims-page")), handle: { crumb: "Claims" } },
      { path: ":orderId", lazy: page(() => import("@/features/orders/order-detail-page")), handle: { crumb: "Order" } },
    ],
  },
  {
    path: "orders/escalations",
    handle: { crumb: "Order escalations" },
    children: [
      { index: true, lazy: page(() => import("@/features/orders/escalations-page")) },
      { path: ":escalationId", lazy: page(() => import("@/features/orders/escalation-detail-page")), handle: { crumb: "Escalation" } },
    ],
  },
  { path: "business-changes", lazy: page(() => import("@/features/organizations/business-changes-page")), handle: { crumb: "Business changes" } },
  { path: "calendar", lazy: page(() => import("@/features/organizations/calendar-page")), handle: { crumb: "UAE calendar" } },
  { path: "policies", lazy: page(() => import("@/features/policies/policies-page")), handle: { crumb: "Policies" } },
  { path: "notifications", lazy: page(() => import("@/features/notifications/templates-page")), handle: { crumb: "Notification templates" } },
  { path: "email-deliveries", lazy: page(() => import("@/features/notifications/email-deliveries-page")), handle: { crumb: "Email delivery log" } },
  { path: "inbox", lazy: page(() => import("@/features/inbox/inbox-page")), handle: { crumb: "Inbox" } },
  { path: "go/:kind/:id", lazy: page(() => import("@/features/inbox/go-page")), handle: { crumb: "Opening" } },
  {
    path: "team",
    handle: { crumb: "Team & Access" },
    lazy: page(() => import("@/features/team/team-layout")),
    children: [
      { index: true, element: <Navigate to="users" replace /> },
      { path: "users", lazy: page(() => import("@/features/team/users-page")), handle: { crumb: "Users" } },
      { path: "users/:userId", lazy: page(() => import("@/features/team/user-detail-page")), handle: { crumb: "User" } },
      { path: "invitations", lazy: page(() => import("@/features/team/invitations-page")), handle: { crumb: "Invitations" } },
      { path: "roles", lazy: page(() => import("@/features/team/roles-page")), handle: { crumb: "Roles" } },
      { path: "roles/:roleId", lazy: page(() => import("@/features/team/role-detail-page")), handle: { crumb: "Role" } },
      { path: "admins", lazy: page(() => import("@/features/team/admins-page")), handle: { crumb: "Platform admins" } },
    ],
  },
  { path: "settings", lazy: page(() => import("@/features/settings/settings-page")), handle: { crumb: "Settings" } },
  {
    path: "account",
    handle: { crumb: "My Profile" },
    children: [
      { index: true, lazy: page(() => import("@/features/account/profile-page")) },
      { path: "security", lazy: page(() => import("@/features/account/security-page")), handle: { crumb: "Security" } },
    ],
  },
  { path: "*", lazy: page(() => import("@/features/errors/not-found-page")), handle: { crumb: "Not found" } },
];

export const routes: RouteObject[] = [
  {
    errorElement: <RouteError />,
    children: [
      {
        element: <RedirectIfAuthenticated />,
        children: [
          { path: "login", lazy: page(() => import("@/features/auth/login-page")) },
          { path: "forgot-password", lazy: page(() => import("@/features/auth/forgot-password-page")) },
        ],
      },
      { path: "reset-password", lazy: page(() => import("@/features/auth/reset-password-page")) },
      // Link in the invitation email. Public: invitees usually have no admin access until they accept.
      { path: "platform/invitation", lazy: page(() => import("@/features/auth/accept-invitation-page")) },
      {
        element: <RequireAuth />,
        children: [{ path: "/", element: <AppLayout />, errorElement: <RouteError />, children: appRoutes }],
      },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes, { basename: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" });
}

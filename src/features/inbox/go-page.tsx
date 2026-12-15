import * as React from "react";
import { Link, useNavigate, useParams } from "react-router";
import { CircleNotchIcon } from "@phosphor-icons/react";
import { adminListingsService } from "@/services/admin-listings.service";
import { adminDeliveryService } from "@/services/admin-delivery.service";
import { EmptyState } from "@/components/feedback/states";

/** Where each record lives in the console, looked up by id (notifications carry only the id). */
const RESOLVE: Record<string, { label: string; fallback: string; find: (id: string) => Promise<string | null> }> = {
  /** Listing → its review page: the version waiting for review if any, else the live one. */
  listing: {
    label: "listing",
    fallback: "/listings?tab=review",
    find: async (id) => {
      const l = await adminListingsService.detail(id);
      const v = l.currentDraftVersionId ?? l.publishedVersionId;
      return v ? `/listings/${l.listingId}/versions/${v}` : null;
    },
  },
  /** Seller sub-order → the parent order (all sellers, payment and delivery in one place). */
  suborder: {
    label: "order",
    fallback: "/orders",
    find: async (id) => {
      const d = await adminDeliveryService.detail(id);
      return d?.orderId ? `/orders/${d.orderId}` : `/delivery/${id}`;
    },
  },
};

/** /go/:kind/:id — opens the screen for a record a notification points at. */
export default function GoPage() {
  const { kind = "", id = "" } = useParams();
  const navigate = useNavigate();
  const target = RESOLVE[kind];
  const [failed, setFailed] = React.useState(!target);

  React.useEffect(() => {
    if (!target) return;
    let live = true;
    target
      .find(id)
      .then((to) => live && (to ? navigate(to, { replace: true }) : setFailed(true)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [target, id, navigate]);

  if (failed)
    return (
      <div className="mx-auto max-w-lg py-16">
        <EmptyState
          title={`This ${target?.label ?? "record"} couldn't be opened`}
          description="It may have been removed, or your role can't view it."
          action={
            <Link to={target?.fallback ?? "/inbox"} className="font-semibold underline underline-offset-4">
              {target ? `Go to ${target.label === "order" ? "orders" : "listings"}` : "Back to inbox"}
            </Link>
          }
        />
      </div>
    );
  return (
    <div className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground" role="status">
      <CircleNotchIcon className="size-5 animate-spin" /> Opening the {target?.label ?? "record"}…
    </div>
  );
}

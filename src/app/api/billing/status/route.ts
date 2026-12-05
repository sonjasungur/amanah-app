import { NextResponse } from "next/server";
import { getAuthenticatedUserId, getServerRepository } from "@/lib/server/auth-utils";
import { getBillingMode, isBillingEnforced } from "@/lib/billing/config";
import { getProducts } from "@/lib/billing/products";
import { resolvePlusAccess, resolvePlusAccessByFeature } from "@/lib/billing/plus-access";

/**
 * Fable 6-H1: no catalog, price or internal reason in public. Without a payment mode the answer is only
 * { enabled: false }; with a test mode the catalog goes to signed-in accounts only.
 *
 * A tab loaded before this answer existed (69b4ccf) reads products and entitlements without checking and its settings
 * page crashed after an update, taking away the way to save open entries (owner order 05.12.2026, M5). Signed-in
 * accounts therefore also get the old fields, empty: no catalog, no price.
 */
export async function GET(request: Request) {
  const mode = getBillingMode();
  const userId = await getAuthenticatedUserId(request);
  if (mode === "disabled") {
    const oldClientFields = userId ? { mode, enforced: false, products: [], purchases: [], entitlements: [] } : {};
    return NextResponse.json({ enabled: false, ...oldClientFields }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!userId) {
    return NextResponse.json({ enabled: true, mode, enforced: isBillingEnforced(), entitlements: [] }, { headers: { "Cache-Control": "no-store" } });
  }
  const repo = getServerRepository();
  const purchases = userId ? await repo.listPurchases(userId) : [];
  const user = userId ? await repo.getUserById(userId) : null;
  const entitlements = [...new Set(purchases.filter((p) => p.status === "paid").map((p) => p.productId))];
  return NextResponse.json({
    enabled: true,
    mode,
    enforced: isBillingEnforced(),
    products: getProducts(),
    purchases: purchases.map((p) => ({
      productId: p.productId,
      providerRef: p.providerRef,
      status: p.status,
      amountCents: p.amountCents,
      currency: p.currency,
      createdAt: p.createdAt,
    })),
    entitlements,
    plusAccess: resolvePlusAccess({ accountCreatedAt: user?.createdAt ?? null, paidPlus: entitlements.includes("vorsorge_plus") }),
    plusAccessByFeature: resolvePlusAccessByFeature({ accountCreatedAt: user?.createdAt ?? null, paidPlus: entitlements.includes("vorsorge_plus") }),
  });
}

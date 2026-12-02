import { NextResponse } from "next/server";
import { getAuthenticatedUserId, getServerRepository } from "@/lib/server/auth-utils";
import { getBillingMode, isBillingEnforced } from "@/lib/billing/config";
import { getProducts } from "@/lib/billing/products";
import { resolvePlusAccess, resolvePlusAccessByFeature } from "@/lib/billing/plus-access";

/**
 * Fable 6-H1: no catalog, price or internal reason in public. Without a payment mode the answer is only
 * { enabled: false }; with a test mode the catalog goes to signed-in accounts only.
 */
export async function GET(request: Request) {
  const mode = getBillingMode();
  if (mode === "disabled") {
    return NextResponse.json({ enabled: false }, { headers: { "Cache-Control": "no-store" } });
  }
  const userId = await getAuthenticatedUserId(request);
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

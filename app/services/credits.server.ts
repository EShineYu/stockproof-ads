import prisma from "../db.server";
import {
  GROWTH_PLAN,
  PLAN_CATALOG,
  STARTER_PLAN,
  type PlanKey,
} from "./plans";

export type { PlanKey };

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export async function getShopPlan(shop: string) {
  let record = await prisma.shopPlan.findUnique({ where: { shop } });
  if (!record) {
    record = await prisma.shopPlan.create({
      data: {
        shop,
        planKey: "free",
        monthlyLimit: PLAN_CATALOG.free.monthlyCredits,
        usedCredits: 0,
      },
    });
  }

  // Auto-reset monthly credit counter every 30 days
  if (Date.now() - record.periodStart.getTime() >= THIRTY_DAYS_MS) {
    record = await prisma.shopPlan.update({
      where: { shop },
      data: {
        usedCredits: 0,
        periodStart: new Date(),
      },
    });
  }

  return {
    ...record,
    remainingCredits: Math.max(0, record.monthlyLimit - record.usedCredits),
  };
}

export async function syncPlanFromShopifySubscriptions(
  shop: string,
  activeSubscriptionNames: string[],
) {
  let targetKey: PlanKey = "free";
  if (activeSubscriptionNames.includes(GROWTH_PLAN)) {
    targetKey = "growth";
  } else if (activeSubscriptionNames.includes(STARTER_PLAN)) {
    targetKey = "starter";
  }

  const limit = PLAN_CATALOG[targetKey].monthlyCredits;
  const existing = await getShopPlan(shop);

  if (existing.planKey === targetKey && existing.monthlyLimit === limit) {
    return existing;
  }

  const updated = await prisma.shopPlan.update({
    where: { shop },
    data: {
      planKey: targetKey,
      monthlyLimit: limit,
    },
  });

  return {
    ...updated,
    remainingCredits: Math.max(0, updated.monthlyLimit - updated.usedCredits),
  };
}

export async function consumeShopCredits(shop: string, amount: number) {
  const current = await getShopPlan(shop);
  const maxAllowedBefore = current.monthlyLimit - amount;
  if (maxAllowedBefore < 0 || current.usedCredits > maxAllowedBefore) {
    return {
      ok: false as const,
      remainingCredits: current.remainingCredits,
      monthlyLimit: current.monthlyLimit,
      planKey: current.planKey as PlanKey,
    };
  }

  const result = await prisma.shopPlan.updateMany({
    where: {
      shop,
      usedCredits: { lte: maxAllowedBefore },
    },
    data: {
      usedCredits: { increment: amount },
    },
  });

  if (result.count === 0) {
    const latest = await getShopPlan(shop);
    return {
      ok: false as const,
      remainingCredits: latest.remainingCredits,
      monthlyLimit: latest.monthlyLimit,
      planKey: latest.planKey as PlanKey,
    };
  }

  const updated = await getShopPlan(shop);
  return {
    ok: true as const,
    remainingCredits: updated.remainingCredits,
    monthlyLimit: updated.monthlyLimit,
    planKey: updated.planKey as PlanKey,
  };
}

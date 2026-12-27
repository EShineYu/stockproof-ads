export const STARTER_PLAN = "Starter Monthly";
export const GROWTH_PLAN = "Growth Monthly";

export type PlanKey = "free" | "starter" | "growth";

export const PLAN_CATALOG = {
  free: {
    key: "free" as const,
    name: "Free",
    priceUsd: 0,
    monthlyCredits: 10,
    description: "10 ad packs / month — 4 static ads + 5 carousel slides + copy per pack.",
  },
  starter: {
    key: "starter" as const,
    shopifyPlanName: STARTER_PLAN,
    name: "Starter",
    priceUsd: 9.9,
    monthlyCredits: 100,
    description: "100 ad packs / month — 1:1, 4:5 & 9:16 exports + Meta/TikTok policy guard.",
  },
  growth: {
    key: "growth" as const,
    shopifyPlanName: GROWTH_PLAN,
    name: "Growth",
    priceUsd: 29,
    monthlyCredits: 500,
    description: "500 ad packs / month — high-volume testing across your full catalog.",
  },
};

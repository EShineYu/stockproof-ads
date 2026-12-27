import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useLoaderData, useNavigation } from "react-router";
import {
  authenticate,
  GROWTH_PLAN,
  PLAN_CATALOG,
  STARTER_PLAN,
} from "../shopify.server";
import { syncPlanFromShopifySubscriptions } from "../services/credits.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  const isTestBilling =
    process.env.SHOPIFY_BILLING_TEST === "true" ||
    process.env.NODE_ENV !== "production";
  const billingCheck = await billing.check({
    plans: [STARTER_PLAN, GROWTH_PLAN],
    isTest: isTestBilling,
  });

  const activeNames = billingCheck.appSubscriptions.map((sub) => sub.name);
  const plan = await syncPlanFromShopifySubscriptions(session.shop, activeNames);

  return {
    plan,
    plans: [PLAN_CATALOG.free, PLAN_CATALOG.starter, PLAN_CATALOG.growth],
    isTestBilling,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { billing } = await authenticate.admin(request);
  const formData = await request.formData();
  const target = String(formData.get("plan") || "");

  const planName =
    target === "growth"
      ? GROWTH_PLAN
      : target === "starter"
        ? STARTER_PLAN
        : null;

  if (!planName) return { error: "Invalid plan selection." };

  const appUrl =
    process.env.SHOPIFY_APP_URL?.trim() ||
    process.env.RENDER_EXTERNAL_URL?.trim() ||
    "";
  const isTestBilling =
    process.env.SHOPIFY_BILLING_TEST === "true" ||
    process.env.NODE_ENV !== "production";
  await billing.request({
    plan: planName,
    isTest: isTestBilling,
    returnUrl: appUrl ? `${appUrl}/app/billing` : undefined,
  });

  return null;
};

export default function BillingPage() {
  const { plan, plans, isTestBilling } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  return (
    <s-page heading="Plans &amp; Monthly Credits">
      <s-section heading="Current Usage">
        <s-stack direction="block" gap="base">
          <s-paragraph>
            Active plan: <s-text type="strong">{plan.planKey.toUpperCase()}</s-text> ·{" "}
            <s-text type="strong">{plan.remainingCredits}</s-text> of {plan.monthlyLimit} ad
            packs remaining this 30-day cycle.
          </s-paragraph>
          <s-paragraph>
            Each pack generates 4 static ad creatives (1:1 / 4:5 / 9:16), 5 social carousel slides,
            policy compliance scanning, and Meta/TikTok ad copy.
          </s-paragraph>
          {isTestBilling && (
            <s-badge tone="info">
              Development test billing enabled — no real charges on dev stores
            </s-badge>
          )}
        </s-stack>
      </s-section>

      <s-section heading="Choose a Plan">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "16px",
          }}
        >
          {plans.map((item) => {
            const isCurrent = plan.planKey === item.key;
            return (
              <div
                key={item.key}
                style={{
                  border: isCurrent ? "2px solid #111827" : "1px solid #E5E7EB",
                  borderRadius: "12px",
                  padding: "20px",
                  background: "#FFFFFF",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "14px",
                }}
              >
                <div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "8px",
                    }}
                  >
                    <strong style={{ fontSize: "18px" }}>{item.name}</strong>
                    {isCurrent && <s-badge tone="success">Current</s-badge>}
                  </div>
                  <div style={{ fontSize: "28px", fontWeight: 700, marginBottom: "8px" }}>
                    {item.priceUsd === 0 ? "$0" : `$${item.priceUsd.toFixed(2)}`}
                    <span style={{ fontSize: "14px", fontWeight: 400, color: "#6B7280" }}>
                      {" "}
                      / month
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: "14px", color: "#4B5563", lineHeight: 1.5 }}>
                    {item.description}
                  </p>
                </div>

                {item.key !== "free" && !isCurrent ? (
                  <Form method="post">
                    <input type="hidden" name="plan" value={item.key} />
                    <s-button
                      type="submit"
                      variant="primary"
                      {...(isSubmitting ? { loading: true } : {})}
                    >
                      Upgrade to {item.name}
                    </s-button>
                  </Form>
                ) : (
                  <s-button disabled variant="secondary">
                    {isCurrent ? "Active Plan" : "Included Free"}
                  </s-button>
                )}
              </div>
            );
          })}
        </div>
      </s-section>
    </s-page>
  );
}

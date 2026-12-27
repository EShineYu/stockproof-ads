import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { createRenderToken } from "../services/render-token.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const batches = await prisma.creativeBatch.findMany({
    where: { shop: session.shop },
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  return {
    batches: batches.map((b) => {
      const compliance = JSON.parse(b.complianceJson) as {
        passed: boolean;
        findings: Array<{ term: string }>;
      };
      return {
        id: b.id,
        shop: b.shop,
        renderSig: createRenderToken(b.shop, b.id),
        productId: b.productId,
        productTitle: b.productTitle,
        productImage: b.productImage,
        format: b.format,
        inventoryCount: b.inventoryCount,
        compliancePassed: compliance.passed,
        flaggedCount: compliance.findings?.length || 0,
        createdAt: b.createdAt.toISOString(),
      };
    }),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const id = String(formData.get("id") || "");
  if (id) {
    await prisma.creativeBatch.deleteMany({
      where: { id, shop: session.shop },
    });
  }
  return { ok: true };
};

export default function HistoryPage() {
  const { batches } = useLoaderData<typeof loader>();

  return (
    <s-page heading="Saved Ad Creative Packs">
      <s-section heading={`Recent Packs (${batches.length})`}>
        {batches.length === 0 ? (
          <s-stack direction="block" gap="base">
            <s-paragraph>
              No creative packs yet. Pick an in-stock product in Creative Studio to generate your
              first 4 static ads + 5-slide carousel.
            </s-paragraph>
            <s-link href="/app">Go to Creative Studio</s-link>
          </s-stack>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {batches.map((b) => (
              <div
                key={b.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "16px",
                  padding: "14px 16px",
                  border: "1px solid #E5E7EB",
                  borderRadius: "10px",
                  background: "#FFFFFF",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                  {b.productImage ? (
                    <img
                      src={b.productImage}
                      alt={b.productTitle}
                      style={{
                        width: "52px",
                        height: "52px",
                        borderRadius: "8px",
                        objectFit: "cover",
                        border: "1px solid #E5E7EB",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: "52px",
                        height: "52px",
                        borderRadius: "8px",
                        background: "#F3F4F6",
                      }}
                    />
                  )}
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "15px" }}>{b.productTitle}</div>
                    <div style={{ fontSize: "13px", color: "#6B7280", marginTop: "3px" }}>
                      Format: {b.format} · Stock: {b.inventoryCount} ·{" "}
                      {new Date(b.createdAt).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <s-badge tone={b.compliancePassed ? "success" : "warning"}>
                    {b.compliancePassed
                      ? "Policy Clean"
                      : `${b.flaggedCount} Sanitized`}
                  </s-badge>
                  <s-link href={`/app?batchId=${encodeURIComponent(b.id)}`}>Open</s-link>
                  <a
                    href={`/render?batchId=${encodeURIComponent(b.id)}&shop=${encodeURIComponent(b.shop)}&sig=${encodeURIComponent(b.renderSig)}&kind=zip`}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      padding: "6px 12px",
                      borderRadius: "6px",
                      background: "#111827",
                      color: "#FFFFFF",
                      textDecoration: "none",
                      fontSize: "13px",
                      fontWeight: 600,
                    }}
                  >
                    Download ZIP
                  </a>
                  <Form method="post">
                    <input type="hidden" name="id" value={b.id} />
                    <s-button type="submit" variant="tertiary">
                      Delete
                    </s-button>
                  </Form>
                </div>
              </div>
            ))}
          </div>
        )}
      </s-section>
    </s-page>
  );
}

import { useEffect, useMemo, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import {
  authenticate,
  GROWTH_PLAN,
  STARTER_PLAN,
} from "../shopify.server";
import {
  consumeShopCredits,
  syncPlanFromShopifySubscriptions,
} from "../services/credits.server";
import {
  generateCreativePack,
  type AdCopyPack,
  type AdCreativeVariant,
  type AdFormat,
  type CarouselSlide,
  type ShopifyProductSummary,
} from "../services/creative-engine.server";
import type { ComplianceFinding } from "../services/compliance.server";
import {
  SCENE_PRESETS,
  generateCommercialSceneDataUrl,
  hasAiSceneProvider,
  type ScenePresetKey,
} from "../services/scene-photo.server";
import { createRenderToken } from "../services/render-token.server";

interface ProductNode {
  id: string;
  title: string;
  handle: string;
  description: string;
  vendor: string;
  productType: string;
  totalInventory: number;
  featuredMedia?: {
    preview?: {
      image?: { url: string } | null;
    } | null;
  } | null;
  priceRangeV2?: {
    minVariantPrice?: { amount: string; currencyCode: string };
  };
  compareAtPriceRange?: {
    maxVariantCompareAtPrice?: { amount: string; currencyCode: string } | null;
  } | null;
}

interface BatchPayload {
  id: string;
  shop: string;
  renderSig: string;
  productId: string;
  productTitle: string;
  productImage: string | null;
  format: AdFormat;
  inventoryCount: number;
  reviewQuote: string;
  variants: AdCreativeVariant[];
  slides: CarouselSlide[];
  adCopy: AdCopyPack;
  compliance: { passed: boolean; findings: ComplianceFinding[] };
}

function serializeBatch(b: {
  id: string;
  shop: string;
  productId: string;
  productTitle: string;
  productImage: string | null;
  format: string;
  inventoryCount: number;
  reviewQuote: string | null;
  variantsJson: string;
  slidesJson: string;
  adCopyJson: string;
  complianceJson: string;
}): BatchPayload {
  return {
    id: b.id,
    shop: b.shop,
    renderSig: createRenderToken(b.shop, b.id),
    productId: b.productId,
    productTitle: b.productTitle,
    productImage: b.productImage,
    format: (b.format === "9:16" || b.format === "4:5" ? b.format : "1:1") as AdFormat,
    inventoryCount: b.inventoryCount,
    reviewQuote: b.reviewQuote || "",
    variants: JSON.parse(b.variantsJson) as AdCreativeVariant[],
    slides: JSON.parse(b.slidesJson) as CarouselSlide[],
    adCopy: JSON.parse(b.adCopyJson) as AdCopyPack,
    compliance: JSON.parse(b.complianceJson) as {
      passed: boolean;
      findings: ComplianceFinding[];
    },
  };
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, billing, session } = await authenticate.admin(request);

  const isTestBilling =
    process.env.SHOPIFY_BILLING_TEST === "true" ||
    process.env.NODE_ENV !== "production";
  const [billingCheck, productsRes] = await Promise.all([
    billing.check({
      plans: [STARTER_PLAN, GROWTH_PLAN],
      isTest: isTestBilling,
    }),
    admin.graphql(
      `#graphql
      query StockProofProducts {
        products(first: 25, query: "status:active") {
          nodes {
            id
            title
            handle
            description
            vendor
            productType
            totalInventory
            featuredMedia {
              preview {
                image {
                  url
                }
              }
            }
            priceRangeV2 {
              minVariantPrice {
                amount
                currencyCode
              }
            }
            compareAtPriceRange {
              maxVariantCompareAtPrice {
                amount
                currencyCode
              }
            }
          }
        }
      }`,
    ),
  ]);

  const activeNames = billingCheck.appSubscriptions.map((sub) => sub.name);
  const plan = await syncPlanFromShopifySubscriptions(session.shop, activeNames);

  const productsJson = (await productsRes.json()) as {
    data?: { products?: { nodes?: ProductNode[] } };
  };
  const nodes = productsJson.data?.products?.nodes || [];
  const products: ShopifyProductSummary[] = nodes.map((p) => {
    const compareAmount = p.compareAtPriceRange?.maxVariantCompareAtPrice?.amount || null;
    return {
      id: p.id,
      title: p.title,
      handle: p.handle,
      description: p.description || "",
      vendor: p.vendor || "",
      productType: p.productType || "",
      price: p.priceRangeV2?.minVariantPrice?.amount || "0",
      compareAtPrice: compareAmount && Number(compareAmount) > 0 ? compareAmount : null,
      currencyCode: p.priceRangeV2?.minVariantPrice?.currencyCode || "USD",
      totalInventory: typeof p.totalInventory === "number" ? p.totalInventory : 0,
      imageUrl: p.featuredMedia?.preview?.image?.url || null,
    };
  });

  const url = new URL(request.url);
  const requestedBatchId = url.searchParams.get("batchId");
  const latestBatchRow = requestedBatchId
    ? await prisma.creativeBatch.findFirst({
        where: { id: requestedBatchId, shop: session.shop },
      })
    : await prisma.creativeBatch.findFirst({
        where: { shop: session.shop },
        orderBy: { createdAt: "desc" },
      });

  return {
    shop: session.shop,
    plan,
    products,
    aiSceneEnabled: hasAiSceneProvider(),
    scenePresets: SCENE_PRESETS.map((p) => ({ key: p.key, label: p.label })),
    initialBatch: latestBatchRow ? serializeBatch(latestBatchRow) : null,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "generate");

  if (intent === "updateVariant") {
    const batchId = String(formData.get("batchId") || "");
    const variantIndex = Number(formData.get("variantIndex") || "0");
    const headline = String(formData.get("headline") || "").slice(0, 95);
    const subcopy = String(formData.get("subcopy") || "").slice(0, 150);
    const ctaText = String(formData.get("ctaText") || "").slice(0, 30);

    const existing = await prisma.creativeBatch.findFirst({
      where: { id: batchId, shop: session.shop },
    });
    if (!existing) return { error: "Creative pack not found." };

    const variants = JSON.parse(existing.variantsJson) as AdCreativeVariant[];
    if (!variants[variantIndex]) return { error: "Invalid variant index." };

    variants[variantIndex] = {
      ...variants[variantIndex],
      headline: headline || variants[variantIndex].headline,
      subcopy: subcopy || variants[variantIndex].subcopy,
      ctaText: ctaText || variants[variantIndex].ctaText,
    };

    const updated = await prisma.creativeBatch.update({
      where: { id: existing.id },
      data: { variantsJson: JSON.stringify(variants) },
    });

    return {
      ok: true,
      intent: "updateVariant",
      batch: serializeBatch(updated),
      renderNonce: Date.now(),
    };
  }

  const productId = String(formData.get("productId") || "");
  const format = (
    formData.get("format") === "9:16" || formData.get("format") === "4:5"
      ? String(formData.get("format"))
      : "1:1"
  ) as AdFormat;
  const reviewQuote = String(formData.get("reviewQuote") || "").trim();
  const offerNote = String(formData.get("offerNote") || "").trim();
  const scenePreset = (String(formData.get("scenePreset") || "original") as ScenePresetKey);
  const allowOutOfStock = formData.get("allowOutOfStock") === "1";

  if (!productId) {
    return { error: "Please select an in-stock product first." };
  }

  // Fetch authoritative live product & inventory directly from Shopify Admin API
  const prodRes = await admin.graphql(
    `#graphql
    query SingleProduct($id: ID!) {
      product(id: $id) {
        id
        title
        handle
        description
        vendor
        productType
        totalInventory
        featuredMedia {
          preview {
            image {
              url
            }
          }
        }
        priceRangeV2 {
          minVariantPrice {
            amount
            currencyCode
          }
        }
        compareAtPriceRange {
          maxVariantCompareAtPrice {
            amount
            currencyCode
          }
        }
      }
    }`,
    { variables: { id: productId } },
  );
  const prodJson = (await prodRes.json()) as { data?: { product?: ProductNode | null } };
  const p = prodJson.data?.product;
  if (!p) {
    return { error: "Product could not be loaded from Shopify." };
  }

  if (p.totalInventory <= 0 && !allowOutOfStock) {
    return {
      error: `Stock Guard blocked generation: "${p.title}" currently has 0 inventory. Restock or enable out-of-stock override.`,
    };
  }

  const creditRes = await consumeShopCredits(session.shop, 1);
  if (!creditRes.ok) {
    return {
      error: `Monthly credit limit reached (${creditRes.monthlyLimit} packs on ${creditRes.planKey.toUpperCase()}). Upgrade in Plans & Credits to continue.`,
      needsUpgrade: true,
    };
  }

  const product: ShopifyProductSummary = {
    id: p.id,
    title: p.title,
    handle: p.handle,
    description: p.description || "",
    vendor: p.vendor || "",
    productType: p.productType || "",
    price: p.priceRangeV2?.minVariantPrice?.amount || "0",
    compareAtPrice:
      p.compareAtPriceRange?.maxVariantCompareAtPrice?.amount &&
      Number(p.compareAtPriceRange.maxVariantCompareAtPrice.amount) > 0
        ? p.compareAtPriceRange.maxVariantCompareAtPrice.amount
        : null,
    currencyCode: p.priceRangeV2?.minVariantPrice?.currencyCode || "USD",
    totalInventory: p.totalInventory,
    imageUrl: p.featuredMedia?.preview?.image?.url || null,
  };

  const [generated, sceneResult] = await Promise.all([
    generateCreativePack({
      product,
      reviewQuote,
      offerNote,
      autoSanitize: true,
    }),
    generateCommercialSceneDataUrl({
      preset: scenePreset,
      productTitle: product.title,
      referenceImageUrl: product.imageUrl,
      format,
    }),
  ]);

  const effectiveImage = sceneResult.dataUrl || product.imageUrl;

  const saved = await prisma.creativeBatch.create({
    data: {
      shop: session.shop,
      productId: product.id,
      productTitle: product.title,
      productHandle: product.handle,
      productImage: effectiveImage,
      priceLabel: `${product.currencyCode} ${product.price}`,
      inventoryCount: product.totalInventory,
      format,
      reviewQuote,
      complianceJson: JSON.stringify(generated.compliance),
      variantsJson: JSON.stringify(generated.variants),
      slidesJson: JSON.stringify(generated.slides),
      adCopyJson: JSON.stringify(generated.adCopy),
    },
  });

  return {
    ok: true,
    intent: "generate",
    batch: serializeBatch(saved),
    remainingCredits: creditRes.remainingCredits,
    generatorSource: generated.generatorSource,
    sceneProvider: sceneResult.provider,
    sceneWarning: sceneResult.warning,
    renderNonce: Date.now(),
  };
};

export default function StudioIndex() {
  const { plan, products, initialBatch, aiSceneEnabled, scenePresets } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const editFetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const [search, setSearch] = useState("");
  const [format, setFormat] = useState<AdFormat>("1:1");
  const [scenePreset, setScenePreset] = useState<ScenePresetKey>(
    aiSceneEnabled ? "minimal-marble" : "original",
  );
  const [reviewQuote, setReviewQuote] = useState("");
  const [offerNote, setOfferNote] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editHeadline, setEditHeadline] = useState("");
  const [editSubcopy, setEditSubcopy] = useState("");
  const [editCta, setEditCta] = useState("");

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!showOutOfStock && p.totalInventory <= 0) return false;
      if (q && !p.title.toLowerCase().includes(q) && !p.vendor.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [products, showOutOfStock, search]);

  const [selectedProductId, setSelectedProductId] = useState<string>(
    initialBatch?.productId || visibleProducts[0]?.id || products[0]?.id || "",
  );

  const activeBatch: BatchPayload | null =
    (editFetcher.data && "batch" in editFetcher.data && editFetcher.data.batch) ||
    (fetcher.data && "batch" in fetcher.data && fetcher.data.batch) ||
    initialBatch;

  const renderNonce =
    (editFetcher.data && "renderNonce" in editFetcher.data && editFetcher.data.renderNonce) ||
    (fetcher.data && "renderNonce" in fetcher.data && fetcher.data.renderNonce) ||
    1;

  const remainingCredits =
    fetcher.data && "remainingCredits" in fetcher.data && typeof fetcher.data.remainingCredits === "number"
      ? fetcher.data.remainingCredits
      : plan.remainingCredits;

  const isGenerating = fetcher.state !== "idle";
  const selectedProduct = products.find((p) => p.id === selectedProductId) || visibleProducts[0];
  const outOfStockCount = products.filter((p) => p.totalInventory <= 0).length;

  useEffect(() => {
    if (fetcher.data && "ok" in fetcher.data && fetcher.data.ok) {
      shopify.toast.show("Ad creative pack ready");
    }
  }, [fetcher.data, shopify]);

  useEffect(() => {
    if (editFetcher.data && "ok" in editFetcher.data && editFetcher.data.ok) {
      shopify.toast.show("Creative copy updated");
      setEditingIndex(null);
    }
  }, [editFetcher.data, shopify]);

  const handleGenerate = () => {
    if (!selectedProduct) return;
    fetcher.submit(
      {
        intent: "generate",
        productId: selectedProduct.id,
        format,
        scenePreset,
        reviewQuote,
        offerNote,
        allowOutOfStock: showOutOfStock ? "1" : "0",
      },
      { method: "POST" },
    );
  };

  const openEditor = (idx: number, v: AdCreativeVariant) => {
    setEditingIndex(idx);
    setEditHeadline(v.headline);
    setEditSubcopy(v.subcopy);
    setEditCta(v.ctaText);
  };

  const saveEdit = () => {
    if (!activeBatch || editingIndex === null) return;
    editFetcher.submit(
      {
        intent: "updateVariant",
        batchId: activeBatch.id,
        variantIndex: String(editingIndex),
        headline: editHeadline,
        subcopy: editSubcopy,
        ctaText: editCta,
      },
      { method: "POST" },
    );
  };

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      shopify.toast.show(`${label} copied`);
    } catch {
      shopify.toast.show("Copy failed — select and copy manually");
    }
  };

  return (
    <s-page heading="StockProof Ads — Creative Studio">
      <s-button
        slot="primary-action"
        onClick={handleGenerate}
        {...(isGenerating ? { loading: true } : {})}
        disabled={!selectedProduct}
      >
        Generate Ad Pack (1 Credit)
      </s-button>

      {/* Credits & Stock Guard Summary */}
      <s-section heading="Store Status &amp; Stock Guard">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <s-badge tone="info">Plan: {plan.planKey.toUpperCase()}</s-badge>
            <s-badge tone={remainingCredits > 0 ? "success" : "critical"}>
              {remainingCredits} / {plan.monthlyLimit} packs left
            </s-badge>
            <s-badge tone="success">
              {products.length - outOfStockCount} in-stock products ready
            </s-badge>
            {outOfStockCount > 0 && (
              <s-badge tone="warning">
                {outOfStockCount} out-of-stock auto-hidden
              </s-badge>
            )}
          </div>
          <s-link href="/app/billing">Upgrade Plan</s-link>
        </div>
      </s-section>

      {fetcher.data && "error" in fetcher.data && fetcher.data.error && (
        <s-section heading="Action Needed">
          <s-paragraph>{fetcher.data.error}</s-paragraph>
          {"needsUpgrade" in fetcher.data && fetcher.data.needsUpgrade && (
            <s-link href="/app/billing">Go to Plans &amp; Credits →</s-link>
          )}
        </s-section>
      )}

      {/* Step 1: Select Real In-Stock Product */}
      <s-section heading="1. Pick an In-Stock Product">
        <div style={{ display: "flex", gap: "12px", alignItems: "center", marginBottom: "14px", flexWrap: "wrap" }}>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search store products..."
            style={{
              flex: "1 1 240px",
              padding: "8px 12px",
              borderRadius: "8px",
              border: "1px solid #D1D5DB",
              fontSize: "14px",
            }}
          />
          <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", color: "#374151" }}>
            <input
              type="checkbox"
              checked={showOutOfStock}
              onChange={(e) => setShowOutOfStock(e.target.checked)}
            />
            Show out-of-stock products ({outOfStockCount})
          </label>
        </div>

        {visibleProducts.length === 0 ? (
          <s-paragraph>
            No matching in-stock products found. Add active inventory in Shopify Products or toggle
            out-of-stock display above.
          </s-paragraph>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))",
              gap: "12px",
            }}
          >
            {visibleProducts.slice(0, 12).map((p) => {
              const selected = selectedProduct?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedProductId(p.id)}
                  style={{
                    textAlign: "left",
                    padding: "10px",
                    borderRadius: "10px",
                    border: selected ? "2px solid #111827" : "1px solid #E5E7EB",
                    background: selected ? "#F9FAFB" : "#FFFFFF",
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  {p.imageUrl ? (
                    <img
                      src={p.imageUrl}
                      alt={p.title}
                      style={{
                        width: "100%",
                        height: "120px",
                        objectFit: "cover",
                        borderRadius: "6px",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: "100%",
                        height: "120px",
                        borderRadius: "6px",
                        background: "#F3F4F6",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "12px",
                        color: "#9CA3AF",
                      }}
                    >
                      No product image
                    </div>
                  )}
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "#111827" }}>
                    {p.title.slice(0, 42)}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "12px",
                      color: "#4B5563",
                    }}
                  >
                    <span>
                      {p.currencyCode} {Number(p.price).toFixed(2)}
                    </span>
                    <span style={{ color: p.totalInventory > 0 ? "#059669" : "#DC2626", fontWeight: 600 }}>
                      {p.totalInventory > 0 ? `${p.totalInventory} in stock` : "Out of stock"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </s-section>

      {/* Step 2: Real Review Proof & Ad Format */}
      <s-section heading="2. Add Real Buyer Proof &amp; Format">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "16px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <label style={{ fontSize: "13px", fontWeight: 600 }}>
              Real Customer Review Quote (Optional — never fabricated)
            </label>
            <textarea
              rows={3}
              value={reviewQuote}
              onChange={(e) => setReviewQuote(e.target.value)}
              placeholder='Paste 1 real verified review, e.g. "Held up through two weeks of travel and still looks brand new."'
              style={{
                padding: "10px",
                borderRadius: "8px",
                border: "1px solid #D1D5DB",
                fontSize: "13px",
                fontFamily: "inherit",
              }}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "13px", fontWeight: 600 }}>Export Aspect Ratio</label>
              <div style={{ display: "flex", gap: "8px" }}>
                {(["1:1", "4:5", "9:16"] as AdFormat[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFormat(f)}
                    style={{
                      flex: 1,
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: format === f ? "2px solid #111827" : "1px solid #D1D5DB",
                      background: format === f ? "#111827" : "#FFFFFF",
                      color: format === f ? "#FFFFFF" : "#111827",
                      fontWeight: 600,
                      fontSize: "13px",
                      cursor: "pointer",
                    }}
                  >
                    {f === "1:1" ? "1:1 Feed" : f === "4:5" ? "4:5 IG/Meta" : "9:16 Reels"}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "13px", fontWeight: 600 }}>
                AI Studio Scene Reshoot (Preserves Real Product)
              </label>
              <select
                value={scenePreset}
                onChange={(e) => setScenePreset(e.target.value as ScenePresetKey)}
                style={{
                  padding: "8px 12px",
                  borderRadius: "8px",
                  border: "1px solid #D1D5DB",
                  fontSize: "13px",
                  background: "#FFFFFF",
                }}
              >
                {scenePresets.map((sp) => (
                  <option key={sp.key} value={sp.key}>
                    {sp.label}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "13px", fontWeight: 600 }}>Offer Badge (Optional)</label>
              <input
                type="text"
                value={offerNote}
                onChange={(e) => setOfferNote(e.target.value)}
                placeholder="e.g. FREE US SHIPPING · SAVE 20%"
                style={{
                  padding: "8px 12px",
                  borderRadius: "8px",
                  border: "1px solid #D1D5DB",
                  fontSize: "13px",
                }}
              />
            </div>

            <div>
              <s-button
                variant="primary"
                onClick={handleGenerate}
                {...(isGenerating ? { loading: true } : {})}
                disabled={!selectedProduct}
              >
                Generate 4 Ad Creatives + 5-Slide Carousel
              </s-button>
            </div>
          </div>
        </div>
      </s-section>

      {/* Step 3: Live Rendered Creatives & Export Pack */}
      {activeBatch && (
        <s-section heading={`3. Generated Pack — ${activeBatch.productTitle}`}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
              marginBottom: "16px",
              padding: "12px 14px",
              borderRadius: "10px",
              background: activeBatch.compliance.passed ? "#ECFDF5" : "#FFFBEB",
              border: activeBatch.compliance.passed ? "1px solid #A7F3D0" : "1px solid #FDE68A",
            }}
          >
            <div style={{ fontSize: "13px", color: "#111827" }}>
              <strong>Meta / TikTok Policy Guard: </strong>
              {activeBatch.compliance.passed
                ? "Passed — no restricted medical, miracle, or guarantee claims detected."
                : `Auto-sanitized ${activeBatch.compliance.findings.length} flagged term(s): ${activeBatch.compliance.findings
                    .map((f) => `"${f.term}" → "${f.safeReplacement}"`)
                    .join("; ")}`}
            </div>
            <a
              href={`/render?batchId=${encodeURIComponent(activeBatch.id)}&shop=${encodeURIComponent(activeBatch.shop)}&sig=${encodeURIComponent(activeBatch.renderSig)}&kind=zip`}
              target="_blank"
              rel="noreferrer"
              style={{
                padding: "8px 16px",
                borderRadius: "8px",
                background: "#111827",
                color: "#FFFFFF",
                textDecoration: "none",
                fontWeight: 600,
                fontSize: "13px",
              }}
            >
              Download Complete ZIP Pack (9 PNGs + Copy)
            </a>
          </div>

          <h3 style={{ margin: "0 0 12px 0", fontSize: "15px" }}>
            4 High-Converting Static Ad Angles ({activeBatch.format})
          </h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
              gap: "16px",
              marginBottom: "24px",
            }}
          >
            {activeBatch.variants.map((v, idx) => (
              <div
                key={v.id}
                style={{
                  border: "1px solid #E5E7EB",
                  borderRadius: "12px",
                  overflow: "hidden",
                  background: "#FFFFFF",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <img
                  src={`/render?batchId=${encodeURIComponent(activeBatch.id)}&shop=${encodeURIComponent(activeBatch.shop)}&sig=${encodeURIComponent(activeBatch.renderSig)}&kind=variant&index=${idx}&v=${renderNonce}`}
                  alt={v.label}
                  style={{ width: "100%", height: "auto", display: "block", background: "#0B0D14" }}
                />
                <div style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={{ fontWeight: 600, fontSize: "14px" }}>{v.label}</div>
                  {editingIndex === idx ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <input
                        value={editHeadline}
                        onChange={(e) => setEditHeadline(e.target.value)}
                        placeholder="Headline"
                        style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #D1D5DB", fontSize: "12px" }}
                      />
                      <input
                        value={editSubcopy}
                        onChange={(e) => setEditSubcopy(e.target.value)}
                        placeholder="Subcopy"
                        style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #D1D5DB", fontSize: "12px" }}
                      />
                      <input
                        value={editCta}
                        onChange={(e) => setEditCta(e.target.value)}
                        placeholder="CTA"
                        style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #D1D5DB", fontSize: "12px" }}
                      />
                      <div style={{ display: "flex", gap: "8px" }}>
                        <s-button variant="primary" onClick={saveEdit}>
                          Save &amp; Re-render
                        </s-button>
                        <s-button variant="tertiary" onClick={() => setEditingIndex(null)}>
                          Cancel
                        </s-button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <s-button variant="secondary" onClick={() => openEditor(idx, v)}>
                        Edit Text
                      </s-button>
                      <a
                        href={`/render?batchId=${encodeURIComponent(activeBatch.id)}&shop=${encodeURIComponent(activeBatch.shop)}&sig=${encodeURIComponent(activeBatch.renderSig)}&kind=variant&index=${idx}&download=1&v=${renderNonce}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: "13px", fontWeight: 600, color: "#111827" }}
                      >
                        PNG ↓
                      </a>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <h3 style={{ margin: "0 0 12px 0", fontSize: "15px" }}>
            5-Slide Social Carousel (TikTok / Instagram / Pinterest)
          </h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: "12px",
              marginBottom: "24px",
            }}
          >
            {activeBatch.slides.map((s, idx) => (
              <div
                key={s.index}
                style={{
                  border: "1px solid #E5E7EB",
                  borderRadius: "10px",
                  overflow: "hidden",
                  background: "#FFFFFF",
                }}
              >
                <img
                  src={`/render?batchId=${encodeURIComponent(activeBatch.id)}&shop=${encodeURIComponent(activeBatch.shop)}&sig=${encodeURIComponent(activeBatch.renderSig)}&kind=slide&index=${idx}&v=${renderNonce}`}
                  alt={s.badge}
                  style={{ width: "100%", height: "auto", display: "block", background: "#0E1016" }}
                />
                <div
                  style={{
                    padding: "8px 10px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: "12px",
                  }}
                >
                  <strong>{s.badge}</strong>
                  <a
                    href={`/render?batchId=${encodeURIComponent(activeBatch.id)}&shop=${encodeURIComponent(activeBatch.shop)}&sig=${encodeURIComponent(activeBatch.renderSig)}&kind=slide&index=${idx}&download=1&v=${renderNonce}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "#111827", fontWeight: 600 }}
                  >
                    PNG ↓
                  </a>
                </div>
              </div>
            ))}
          </div>

          <h3 style={{ margin: "0 0 10px 0", fontSize: "15px" }}>Copy-Ready Ad Copy</h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: "12px",
            }}
          >
            <div style={{ padding: "14px", border: "1px solid #E5E7EB", borderRadius: "10px", background: "#F9FAFB" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                <strong>Meta Primary Text &amp; Headline</strong>
                <s-button
                  variant="tertiary"
                  onClick={() =>
                    copyText(
                      "Meta Copy",
                      `${activeBatch.adCopy.metaHeadline}\n\n${activeBatch.adCopy.metaPrimaryText}`,
                    )
                  }
                >
                  Copy
                </s-button>
              </div>
              <div style={{ fontSize: "13px", fontWeight: 600, marginBottom: "6px" }}>
                {activeBatch.adCopy.metaHeadline}
              </div>
              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "12px", fontFamily: "inherit", color: "#374151" }}>
                {activeBatch.adCopy.metaPrimaryText}
              </pre>
            </div>

            <div style={{ padding: "14px", border: "1px solid #E5E7EB", borderRadius: "10px", background: "#F9FAFB" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                <strong>TikTok / Reels Caption</strong>
                <s-button
                  variant="tertiary"
                  onClick={() =>
                    copyText(
                      "TikTok Caption",
                      `${activeBatch.adCopy.tiktokCaption} ${activeBatch.adCopy.hashtags.join(" ")}`,
                    )
                  }
                >
                  Copy
                </s-button>
              </div>
              <p style={{ margin: "0 0 8px 0", fontSize: "13px", color: "#374151", lineHeight: 1.5 }}>
                {activeBatch.adCopy.tiktokCaption}
              </p>
              <div style={{ fontSize: "12px", color: "#2563EB" }}>
                {activeBatch.adCopy.hashtags.join(" ")}
              </div>
            </div>
          </div>
        </s-section>
      )}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};

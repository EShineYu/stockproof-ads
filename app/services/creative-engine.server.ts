import { scanAdCompliance, type ComplianceFinding } from "./compliance.server";

export type AdFormat = "1:1" | "4:5" | "9:16";
export type VariantLayout = "comparison" | "review-proof" | "hero-offer" | "benefit-callout";

export interface ShopifyProductSummary {
  id: string;
  title: string;
  handle: string;
  description: string;
  vendor: string;
  productType: string;
  price: string;
  compareAtPrice: string | null;
  currencyCode: string;
  totalInventory: number;
  imageUrl: string | null;
}

export interface AdCreativeVariant {
  id: string;
  layout: VariantLayout;
  label: string;
  badge: string;
  headline: string;
  subcopy: string;
  ctaText: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
  compareBefore?: string[];
  compareAfter?: string[];
  calloutPoints?: string[];
  reviewQuote?: string;
}

export interface CarouselSlide {
  index: number;
  role: "hook" | "pain" | "solution" | "proof" | "cta";
  badge: string;
  headline: string;
  subcopy: string;
}

export interface AdCopyPack {
  metaPrimaryText: string;
  metaHeadline: string;
  tiktokCaption: string;
  hashtags: string[];
}

export interface GeneratedCreativePack {
  variants: AdCreativeVariant[];
  slides: CarouselSlide[];
  adCopy: AdCopyPack;
  compliance: {
    passed: boolean;
    findings: ComplianceFinding[];
  };
  generatorSource: "gemini" | "openai" | "zhipu" | "structured";
}

function cleanText(input: string | undefined | null, maxLen: number): string {
  const normalized = String(input || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (normalized.length <= maxLen) return normalized;
  const sliced = normalized.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced).trim();
}

function computeSavingsBadge(price: string, compareAtPrice: string | null, currencyCode: string): string {
  const p = Number(price);
  const c = Number(compareAtPrice || 0);
  if (Number.isFinite(p) && Number.isFinite(c) && c > p && p > 0) {
    const pct = Math.round(((c - p) / c) * 100);
    if (pct >= 5 && pct <= 90) {
      return `SAVE ${pct}% TODAY`;
    }
  }
  return p > 0 ? `IN STOCK · ${currencyCode} ${p.toFixed(2)}` : "IN STOCK NOW";
}

function extractSentences(desc: string): string[] {
  const cleaned = cleanText(desc, 600);
  if (!cleaned) return [];
  return cleaned
    .split(/[.!?•\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 10 && s.length <= 90)
    .slice(0, 4);
}

function buildStructuredFallback(
  product: ShopifyProductSummary,
  reviewQuote: string,
  offerNote: string,
): { variants: AdCreativeVariant[]; slides: CarouselSlide[]; adCopy: AdCopyPack } {
  const title = cleanText(product.title, 48) || "Featured Product";
  const brand = cleanText(product.vendor, 28) || "Store Favorite";
  const sentences = extractSentences(product.description);
  const primaryBenefit = sentences[0] || `Designed to upgrade your daily routine with ${title}.`;
  const secondBenefit = sentences[1] || "Built for reliable everyday use and clean finish.";
  const thirdBenefit = sentences[2] || "Ready to ship directly from active store inventory.";
  const savingsBadge = offerNote
    ? cleanText(offerNote, 28).toUpperCase()
    : computeSavingsBadge(product.price, product.compareAtPrice, product.currencyCode);
  const priceDisplay =
    Number(product.price) > 0
      ? `${product.currencyCode} ${Number(product.price).toFixed(2)}`
      : "Shop Direct";
  const safeQuote = cleanText(reviewQuote, 140);

  const variants: AdCreativeVariant[] = [
    {
      id: "v-comparison",
      layout: "comparison",
      label: "Us vs. Ordinary",
      badge: "SMART UPGRADE",
      headline: `Why shoppers switch to ${title}`,
      subcopy: primaryBenefit.slice(0, 110),
      ctaText: "Shop In-Stock Now",
      bgColor: "#0B0D14",
      textColor: "#FFFFFF",
      accentColor: "#22C55E",
      compareBefore: [
        "Generic lookalikes that wear out fast",
        "Cluttered setup and inconsistent quality",
        "Long backorder delays",
      ],
      compareAfter: [
        cleanText(primaryBenefit, 36),
        cleanText(secondBenefit, 36),
        `In stock now (${product.totalInventory} available)`,
      ],
    },
    {
      id: "v-review",
      layout: "review-proof",
      label: safeQuote ? "Verified Review Card" : "Customer Proof Card",
      badge: safeQuote ? "REAL BUYER REVIEW" : "STORE FAVORITE",
      headline: safeQuote ? `"${cleanText(safeQuote, 88)}"` : `Meet ${title}`,
      subcopy: safeQuote
        ? `${title} — ${priceDisplay}`
        : primaryBenefit.slice(0, 110),
      ctaText: `Order ${priceDisplay}`,
      bgColor: "#FAF8F5",
      textColor: "#111827",
      accentColor: "#111827",
      reviewQuote: safeQuote || primaryBenefit.slice(0, 110),
    },
    {
      id: "v-hero",
      layout: "hero-offer",
      label: "DTC Minimal Offer",
      badge: savingsBadge,
      headline: title,
      subcopy: `${primaryBenefit.slice(0, 90)} · ${priceDisplay}`,
      ctaText: "Shop Now →",
      bgColor: "#111318",
      textColor: "#FFFFFF",
      accentColor: "#FACC15",
    },
    {
      id: "v-benefits",
      layout: "benefit-callout",
      label: "3-Point Feature Stack",
      badge: brand.toUpperCase(),
      headline: `3 reasons ${title} earns its spot`,
      subcopy: `Ready to ship today at ${priceDisplay}.`,
      ctaText: "View Product →",
      bgColor: "#0F172A",
      textColor: "#F8FAFC",
      accentColor: "#38BDF8",
      calloutPoints: [
        primaryBenefit.slice(0, 42),
        secondBenefit.slice(0, 42),
        thirdBenefit.slice(0, 42),
      ],
    },
  ];

  const slides: CarouselSlide[] = [
    {
      index: 0,
      role: "hook",
      badge: "01 / HOOK",
      headline: `Still settling for less than ${title}?`,
      subcopy: "Swipe to see what makes this in-stock upgrade worth it.",
    },
    {
      index: 1,
      role: "pain",
      badge: "02 / THE PROBLEM",
      headline: "Most alternatives cut corners where it matters",
      subcopy: "Cheap materials, awkward design, and disappointing everyday performance.",
    },
    {
      index: 2,
      role: "solution",
      badge: "03 / THE FIX",
      headline: title,
      subcopy: primaryBenefit.slice(0, 120),
    },
    {
      index: 3,
      role: "proof",
      badge: safeQuote ? "04 / REAL REVIEW" : "04 / WHY IT WORKS",
      headline: safeQuote ? `"${cleanText(safeQuote, 82)}"` : cleanText(secondBenefit, 72),
      subcopy: thirdBenefit.slice(0, 110),
    },
    {
      index: 4,
      role: "cta",
      badge: "05 / IN STOCK",
      headline: `Ready to ship at ${priceDisplay}`,
      subcopy: offerNote ? cleanText(offerNote, 90) : "Tap the link to grab yours before stock runs low.",
    },
  ];

  const adCopy: AdCopyPack = {
    metaPrimaryText: [
      safeQuote ? `"${safeQuote}"` : primaryBenefit,
      "",
      `${title} is in stock and ready to ship (${priceDisplay}).`,
      `• ${secondBenefit}`,
      `• ${thirdBenefit}`,
      offerNote ? `Offer: ${cleanText(offerNote, 80)}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    metaHeadline: `${title} — ${savingsBadge}`,
    tiktokCaption: `${title} is finally back in stock. ${primaryBenefit} #shopify #productfind`,
    hashtags: ["#ecommerce", "#shopsmall", "#productupgrade", "#tiktokmademebuyit"],
  };

  return { variants, slides, adCopy };
}

async function callOptionalLLM(
  product: ShopifyProductSummary,
  reviewQuote: string,
  offerNote: string,
): Promise<{
  source: "gemini" | "openai" | "zhipu";
  data: { variants: AdCreativeVariant[]; slides: CarouselSlide[]; adCopy: AdCopyPack };
} | null> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const zhipuKey = process.env.ZHIPU_API_KEY?.trim();
  if (!geminiKey && !openaiKey && !zhipuKey) return null;

  const prompt = `You are a senior DTC performance marketer writing compliant Meta/TikTok/Pinterest ad creatives for a real Shopify merchant.
CRITICAL RULES:
- Use ONLY facts from the product info and the merchant's real review quote below.
- NEVER invent fake star ratings, fake buyer counts (no "10,000+ happy customers"), or medical/guaranteed claims.
- Keep headlines punchy (4-9 words), subcopy crisp (under 110 chars).

PRODUCT:
- Title: ${product.title}
- Vendor: ${product.vendor}
- Price: ${product.currencyCode} ${product.price}${product.compareAtPrice ? ` (Compare at ${product.compareAtPrice})` : ""}
- Live Stock: ${product.totalInventory}
- Description: ${cleanText(product.description, 450)}
- Real Customer Review Quote: ${cleanText(reviewQuote, 180) || "(none provided — do NOT invent one)"}
- Merchant Offer Note: ${cleanText(offerNote, 80) || "(none)"}

Return ONLY raw valid JSON matching:
{
  "variants": [
    { "id": "v-comparison", "layout": "comparison", "label": "Us vs. Ordinary", "badge": "string", "headline": "string", "subcopy": "string", "ctaText": "string", "bgColor": "#0B0D14", "textColor": "#FFFFFF", "accentColor": "#22C55E", "compareBefore": ["s1","s2","s3"], "compareAfter": ["s1","s2","s3"] },
    { "id": "v-review", "layout": "review-proof", "label": "Verified Proof", "badge": "string", "headline": "string", "subcopy": "string", "ctaText": "string", "bgColor": "#FAF8F5", "textColor": "#111827", "accentColor": "#111827", "reviewQuote": "string" },
    { "id": "v-hero", "layout": "hero-offer", "label": "DTC Minimal Offer", "badge": "string", "headline": "string", "subcopy": "string", "ctaText": "string", "bgColor": "#111318", "textColor": "#FFFFFF", "accentColor": "#FACC15" },
    { "id": "v-benefits", "layout": "benefit-callout", "label": "3-Point Feature Stack", "badge": "string", "headline": "string", "subcopy": "string", "ctaText": "string", "bgColor": "#0F172A", "textColor": "#F8FAFC", "accentColor": "#38BDF8", "calloutPoints": ["p1","p2","p3"] }
  ],
  "slides": [
    { "index": 0, "role": "hook", "badge": "01 / HOOK", "headline": "string", "subcopy": "string" },
    { "index": 1, "role": "pain", "badge": "02 / PROBLEM", "headline": "string", "subcopy": "string" },
    { "index": 2, "role": "solution", "badge": "03 / SOLUTION", "headline": "string", "subcopy": "string" },
    { "index": 3, "role": "proof", "badge": "04 / PROOF", "headline": "string", "subcopy": "string" },
    { "index": 4, "role": "cta", "badge": "05 / SHOP", "headline": "string", "subcopy": "string" }
  ],
  "adCopy": {
    "metaPrimaryText": "string",
    "metaHeadline": "string",
    "tiktokCaption": "string",
    "hashtags": ["#tag1", "#tag2", "#tag3", "#tag4"]
  }
}`;

  try {
    if (geminiKey) {
      const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.6,
              responseMimeType: "application/json",
            },
          }),
          signal: AbortSignal.timeout(20_000),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const raw = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const parsed = JSON.parse(raw.replace(/^```(?:json)?|```$/g, "").trim());
        if (Array.isArray(parsed.variants) && parsed.variants.length === 4 && Array.isArray(parsed.slides)) {
          return { source: "gemini", data: parsed };
        }
      }
    }

    if (openaiKey) {
      const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.6,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = json.choices?.[0]?.message?.content || "";
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.variants) && parsed.variants.length === 4 && Array.isArray(parsed.slides)) {
          return { source: "openai", data: parsed };
        }
      }
    }

    if (zhipuKey) {
      const model = process.env.ZHIPU_MODEL?.trim() || "glm-4-flash";
      const res = await fetch("https://open.bigmodel.cn/api/paas/v4/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${zhipuKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.6,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = json.choices?.[0]?.message?.content || "";
        const parsed = JSON.parse(raw.replace(/^```(?:json)?|```$/g, "").trim());
        if (Array.isArray(parsed.variants) && parsed.variants.length === 4 && Array.isArray(parsed.slides)) {
          return { source: "zhipu", data: parsed };
        }
      }
    }
  } catch {
    // Graceful fallback to structured grounded generator
  }

  return null;
}

export async function generateCreativePack(opts: {
  product: ShopifyProductSummary;
  reviewQuote?: string;
  offerNote?: string;
  autoSanitize?: boolean;
}): Promise<GeneratedCreativePack> {
  const findingsMap = new Map<string, ComplianceFinding>();
  const applyScan = (text: string): string => {
    const scan = scanAdCompliance(text);
    for (const f of scan.findings) {
      findingsMap.set(f.term.toLowerCase(), f);
    }
    return opts.autoSanitize === false ? text : scan.sanitizedText;
  };

  // Pre-scan full merchant inputs BEFORE truncation so mid-word slicing never bypasses compliance rules
  const reviewQuote = cleanText(applyScan(opts.reviewQuote || ""), 220);
  const offerNote = cleanText(applyScan(opts.offerNote || ""), 80);
  const safeProduct: ShopifyProductSummary = {
    ...opts.product,
    description: applyScan(opts.product.description || ""),
  };

  const llm = await callOptionalLLM(safeProduct, reviewQuote, offerNote);
  const raw = llm ? llm.data : buildStructuredFallback(safeProduct, reviewQuote, offerNote);
  const source = llm ? llm.source : "structured";

  const variants = raw.variants.slice(0, 4).map((v) => ({
    ...v,
    badge: applyScan(cleanText(v.badge, 32)),
    headline: applyScan(cleanText(v.headline, 95)),
    subcopy: applyScan(cleanText(v.subcopy, 150)),
    ctaText: applyScan(cleanText(v.ctaText, 30)),
    reviewQuote: v.reviewQuote ? applyScan(cleanText(v.reviewQuote, 150)) : undefined,
    compareBefore: v.compareBefore?.slice(0, 3).map((s) => applyScan(cleanText(s, 46))),
    compareAfter: v.compareAfter?.slice(0, 3).map((s) => applyScan(cleanText(s, 46))),
    calloutPoints: v.calloutPoints?.slice(0, 3).map((s) => applyScan(cleanText(s, 46))),
  }));

  const slides = raw.slides.slice(0, 5).map((s, i) => ({
    ...s,
    index: i,
    badge: applyScan(cleanText(s.badge, 24)),
    headline: applyScan(cleanText(s.headline, 90)),
    subcopy: applyScan(cleanText(s.subcopy, 150)),
  }));

  const adCopy: AdCopyPack = {
    metaPrimaryText: applyScan(String(raw.adCopy.metaPrimaryText || "").slice(0, 600)),
    metaHeadline: applyScan(cleanText(raw.adCopy.metaHeadline, 90)),
    tiktokCaption: applyScan(cleanText(raw.adCopy.tiktokCaption, 220)),
    hashtags: Array.isArray(raw.adCopy.hashtags)
      ? raw.adCopy.hashtags.slice(0, 6).map((h) => cleanText(h, 28))
      : [],
  };

  const findings = Array.from(findingsMap.values());
  return {
    variants,
    slides,
    adCopy,
    compliance: {
      passed: findings.length === 0,
      findings,
    },
    generatorSource: source,
  };
}

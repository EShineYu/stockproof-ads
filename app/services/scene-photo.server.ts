import type { AdFormat } from "./creative-engine.server";

export type ScenePresetKey =
  | "original"
  | "minimal-marble"
  | "nordic-wood"
  | "outdoor-sunlight"
  | "dark-luxury";

export const SCENE_PRESETS: Array<{
  key: ScenePresetKey;
  label: string;
  prompt: string;
}> = [
  {
    key: "original",
    label: "Original Product Photo (Instant)",
    prompt: "",
  },
  {
    key: "minimal-marble",
    label: "AI Studio · Minimal White Marble",
    prompt:
      "Place the exact product naturally on a clean matte white Carrara marble countertop with soft diffused morning daylight, subtle realistic contact shadows, minimalist editorial DTC commercial photography, crisp focus, generous clean negative space, zero text or logos added.",
  },
  {
    key: "nordic-wood",
    label: "AI Studio · Sunlit Nordic Wood",
    prompt:
      "Place the exact product naturally on a warm Scandinavian oak tabletop next to soft sunlit linen shadows, warm golden-hour window light, high-end lifestyle commercial photography, realistic reflections and shadows, generous negative space, zero text.",
  },
  {
    key: "outdoor-sunlight",
    label: "AI Studio · Crisp Outdoor Daylight",
    prompt:
      "Place the exact product naturally on weathered natural stone outdoors with soft dappled sunlight and blurred greenery bokeh in the background, authentic editorial product photography, realistic lighting, zero embedded text.",
  },
  {
    key: "dark-luxury",
    label: "AI Studio · Dark Slate Spotlight",
    prompt:
      "Place the exact product naturally on dark charcoal slate stone with dramatic studio rim lighting, subtle specular highlights, luxury commercial product photography, clean dark negative space, zero text.",
  },
];

export function hasAiSceneProvider(): boolean {
  return Boolean(
    process.env.OPENAI_API_KEY?.trim() ||
      process.env.ARK_API_KEY?.trim() ||
      process.env.GEMINI_API_KEY?.trim(),
  );
}

async function fetchProductImage(url: string): Promise<{ buf: Buffer; mime: string } | null> {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": "StockProofAds/1.0" },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!/^image\/(png|jpeg|jpg|webp)$/.test(ct)) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > 5 * 1024 * 1024) return null;
    return { buf: Buffer.from(arr), mime: ct === "image/jpg" ? "image/jpeg" : ct };
  } catch {
    return null;
  }
}

export async function generateCommercialSceneDataUrl(opts: {
  preset: ScenePresetKey;
  productTitle: string;
  referenceImageUrl?: string | null;
  format: AdFormat;
}): Promise<{ dataUrl: string | null; provider: string | null; warning?: string }> {
  if (opts.preset === "original") {
    return { dataUrl: null, provider: null };
  }

  const presetDef = SCENE_PRESETS.find((p) => p.key === opts.preset);
  if (!presetDef) return { dataUrl: null, provider: null };

  const refImg = opts.referenceImageUrl ? await fetchProductImage(opts.referenceImageUrl) : null;
  const fullPrompt = `${presetDef.prompt} Product: ${opts.productTitle}. Preserve the exact physical product shape, colors, and original label with zero distortion.`;

  // 1. OpenAI gpt-image-1 (best real-product preservation via /images/edits)
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey && refImg) {
    try {
      const form = new FormData();
      form.append("model", process.env.OPENAI_IMAGE_MODEL?.trim() || "gpt-image-1");
      form.append("prompt", fullPrompt);
      form.append("size", opts.format === "1:1" ? "1024x1024" : "1024x1536");
      form.append("output_format", "jpeg");
      form.append(
        "image",
        new Blob([new Uint8Array(refImg.buf)], { type: refImg.mime }),
        "product.png",
      );

      const res = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { Authorization: `Bearer ${openaiKey}` },
        body: form,
        signal: AbortSignal.timeout(55_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
        if (data.data?.[0]?.b64_json) {
          return {
            dataUrl: `data:image/jpeg;base64,${data.data[0].b64_json}`,
            provider: "openai-image",
          };
        }
      }
    } catch {
      // fall through to next provider
    }
  }

  // 2. Volcengine Seedream (high commercial fidelity with reference image)
  const arkKey = process.env.ARK_API_KEY?.trim();
  if (arkKey) {
    try {
      const size =
        opts.format === "9:16"
          ? "1440x2560"
          : opts.format === "4:5"
            ? "1600x2000"
            : "2048x2048";
      const payload: Record<string, unknown> = {
        model: process.env.ARK_IMAGE_MODEL?.trim() || "doubao-seedream-5-0-flash-260915",
        prompt: fullPrompt.slice(0, 1600),
        size,
        watermark: false,
        response_format: "b64_json",
      };
      if (refImg) {
        payload.image = [`data:${refImg.mime};base64,${refImg.buf.toString("base64")}`];
      }
      const res = await fetch("https://ark.cn-beijing.volces.com/api/v3/images/generations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${arkKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(55_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
        if (data.data?.[0]?.b64_json) {
          return {
            dataUrl: `data:image/jpeg;base64,${data.data[0].b64_json}`,
            provider: "seedream",
          };
        }
        if (data.data?.[0]?.url) {
          const dl = await fetchProductImage(data.data[0].url);
          if (dl) {
            return {
              dataUrl: `data:${dl.mime};base64,${dl.buf.toString("base64")}`,
              provider: "seedream",
            };
          }
        }
      }
    } catch {
      // fall through
    }
  }

  // 3. Gemini native image editing fallback
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    try {
      const parts: Array<Record<string, unknown>> = [];
      if (refImg) {
        parts.push({
          inlineData: { mimeType: refImg.mime, data: refImg.buf.toString("base64") },
        });
      }
      parts.push({ text: `${fullPrompt}\nAspect ratio: ${opts.format}.` });
      const model = process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-2.5-flash-image";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": geminiKey,
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: { responseModalities: ["IMAGE"] },
          }),
          signal: AbortSignal.timeout(55_000),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
          }>;
        };
        const inline = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
        if (inline?.data) {
          return {
            dataUrl: `data:${inline.mimeType || "image/png"};base64,${inline.data}`,
            provider: "gemini-image",
          };
        }
      }
    } catch {
      // graceful fallback
    }
  }

  return {
    dataUrl: null,
    provider: null,
    warning: "AI Scene Studio fell back to your original product image (configure OPENAI_API_KEY, ARK_API_KEY, or GEMINI_API_KEY to enable studio reshooting).",
  };
}

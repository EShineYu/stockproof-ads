import fs from "node:fs";
import React from "react";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import type { AdCreativeVariant, AdFormat, CarouselSlide } from "./creative-engine.server";

let cachedFontRegular: ArrayBuffer | null = null;
let cachedFontBold: ArrayBuffer | null = null;

function readFirstExistingFont(paths: string[]): ArrayBuffer | null {
  for (const p of paths) {
    try {
      if (fs.existsSync(p)) {
        const buf = fs.readFileSync(p);
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      }
    } catch {
      // try next
    }
  }
  return null;
}

async function fetchFontBuffer(url: string): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

async function loadFonts() {
  if (!cachedFontRegular) {
    cachedFontRegular =
      readFirstExistingFont([
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
      ]) ||
      (await fetchFontBuffer(
        "https://cdn.jsdelivr.net/fontsource/fonts/inter@latest/latin-400-normal.ttf",
      ));
  }
  if (!cachedFontBold) {
    cachedFontBold =
      readFirstExistingFont([
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
      ]) ||
      (await fetchFontBuffer(
        "https://cdn.jsdelivr.net/fontsource/fonts/inter@latest/latin-700-normal.ttf",
      )) ||
      cachedFontRegular;
  }

  const fonts: Array<{ name: string; data: ArrayBuffer; weight: 400 | 700; style: "normal" }> = [];
  if (cachedFontRegular) {
    fonts.push({ name: "Inter", data: cachedFontRegular, weight: 400, style: "normal" });
  }
  if (cachedFontBold) {
    fonts.push({ name: "Inter", data: cachedFontBold, weight: 700, style: "normal" });
  }
  return fonts;
}

function isAllowedImageUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host === "169.254.169.254" ||
      host.endsWith(".local")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function normalizeFetchableImageUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    // Shopify CDN supports on-the-fly format=jpg conversion so Satori never chokes on WebP/AVIF
    if (u.hostname.endsWith("cdn.shopify.com")) {
      u.searchParams.set("format", "jpg");
      if (!u.searchParams.has("width")) {
        u.searchParams.set("width", "1080");
      }
      return u.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

async function resolveRemoteImageDataUrl(imageUrl?: string | null): Promise<string | null> {
  if (!imageUrl) return null;
  if (
    /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(imageUrl) &&
    imageUrl.length <= 8 * 1024 * 1024
  ) {
    return imageUrl;
  }
  if (!isAllowedImageUrl(imageUrl)) return null;
  try {
    const fetchUrl = normalizeFetchableImageUrl(imageUrl);
    const res = await fetch(fetchUrl, {
      signal: AbortSignal.timeout(8000),
      headers: {
        "User-Agent": "StockProofAds/1.0",
        Accept: "image/jpeg,image/png,*/*;q=0.5",
      },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    // Satori natively supports PNG & JPEG (not WebP/AVIF)
    if (!/^image\/(png|jpeg|jpg)$/.test(ct)) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > 5 * 1024 * 1024) return null;
    const mime = ct === "image/jpg" ? "image/jpeg" : ct;
    return `data:${mime};base64,${Buffer.from(arr).toString("base64")}`;
  } catch {
    return null;
  }
}

function getDimensions(format: AdFormat): { width: number; height: number } {
  if (format === "9:16") return { width: 1080, height: 1920 };
  if (format === "4:5") return { width: 1080, height: 1350 };
  return { width: 1080, height: 1080 };
}

function isDarkHex(hex: string): boolean {
  const c = hex.replace("#", "");
  if (c.length !== 6) return true;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 145;
}

function renderVisualBox(
  imgSrc: string | null,
  heightPx: number,
  brand: string,
  badge: string,
  darkTheme: boolean,
): React.ReactElement {
  if (imgSrc) {
    return React.createElement(
      "div",
      {
        style: {
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          width: "100%",
          height: `${heightPx}px`,
          borderRadius: "24px",
          overflow: "hidden",
          backgroundColor: "#FFFFFF",
          border: darkTheme ? "2px solid rgba(255,255,255,0.14)" : "1px solid rgba(17,24,39,0.12)",
        },
      },
      React.createElement("img", {
        src: imgSrc,
        style: { width: "100%", height: "100%", objectFit: "contain" },
      }),
    );
  }
  return React.createElement(
    "div",
    {
      style: {
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        gap: "14px",
        width: "100%",
        height: `${heightPx}px`,
        borderRadius: "24px",
        backgroundImage: darkTheme
          ? "linear-gradient(135deg, #1E293B 0%, #0F172A 60%, #111827 100%)"
          : "linear-gradient(135deg, #F3F4F6 0%, #E5E7EB 100%)",
        border: darkTheme ? "2px solid rgba(255,255,255,0.12)" : "1px solid rgba(17,24,39,0.12)",
      },
    },
    React.createElement(
      "div",
      {
        style: {
          fontSize: "44px",
          fontWeight: 700,
          color: darkTheme ? "#FFFFFF" : "#111827",
          letterSpacing: "2px",
        },
      },
      brand || "STORE",
    ),
    React.createElement(
      "div",
      {
        style: {
          fontSize: "20px",
          fontWeight: 700,
          color: darkTheme ? "#94A3B8" : "#4B5563",
        },
      },
      badge,
    ),
  );
}

function buildVariantElement(
  v: AdCreativeVariant,
  format: AdFormat,
  imgSrc: string | null,
  brand: string,
): React.ReactElement {
  const { width, height } = getDimensions(format);
  const isStory = format === "9:16";
  const isPortrait = format === "4:5";
  const padX = isStory ? 60 : 48;
  const padY = isStory ? 76 : 48;
  const bgColor = /^#[0-9a-f]{6}$/i.test(v.bgColor) ? v.bgColor : "#0B0D14";
  const textColor = /^#[0-9a-f]{6}$/i.test(v.textColor) ? v.textColor : "#FFFFFF";
  const accentColor = /^#[0-9a-f]{6}$/i.test(v.accentColor) ? v.accentColor : "#22C55E";
  const accentText = isDarkHex(accentColor) ? "#FFFFFF" : "#09090B";

  if (v.layout === "comparison") {
    const before = (v.compareBefore || []).slice(0, 3);
    const after = (v.compareAfter || []).slice(0, 3);
    return React.createElement(
      "div",
      {
        style: {
          width: `${width}px`,
          height: `${height}px`,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#0B0D14",
          color: "#FFFFFF",
          fontFamily: "Inter",
          padding: `${padY}px ${padX}px`,
        },
      },
      React.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "14px", width: "100%" } },
        React.createElement(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" } },
          React.createElement(
            "div",
            {
              style: {
                display: "flex",
                padding: "10px 22px",
                borderRadius: "999px",
                backgroundColor: accentColor,
                color: accentText,
                fontSize: "20px",
                fontWeight: 700,
              },
            },
            v.badge,
          ),
          React.createElement(
            "div",
            { style: { fontSize: "20px", color: "#A1A1AA", fontWeight: 700 } },
            brand,
          ),
        ),
        React.createElement(
          "div",
          { style: { fontSize: isStory ? "52px" : "42px", fontWeight: 700, lineHeight: 1.15 } },
          v.headline,
        ),
      ),
      renderVisualBox(imgSrc, isStory ? 560 : isPortrait ? 400 : 300, brand, v.badge, true),
      React.createElement(
        "div",
        { style: { display: "flex", gap: "18px", width: "100%" } },
        React.createElement(
          "div",
          {
            style: {
              flex: 1,
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              padding: "22px",
              borderRadius: "20px",
              backgroundColor: "rgba(255,255,255,0.05)",
              border: "1px solid rgba(255,255,255,0.1)",
            },
          },
          React.createElement(
            "div",
            { style: { fontSize: "20px", fontWeight: 700, color: "#FCA5A5" } },
            "ORDINARY OPTIONS",
          ),
          ...before.map((item, idx) =>
            React.createElement(
              "div",
              { key: idx, style: { display: "flex", gap: "10px", fontSize: "19px", color: "#D4D4D8", lineHeight: 1.35 } },
              React.createElement("span", { style: { color: "#F87171", fontWeight: 700 } }, "-"),
              React.createElement("span", null, item),
            ),
          ),
        ),
        React.createElement(
          "div",
          {
            style: {
              flex: 1,
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              padding: "22px",
              borderRadius: "20px",
              backgroundColor: "rgba(34,197,94,0.12)",
              border: "2px solid rgba(34,197,94,0.45)",
            },
          },
          React.createElement(
            "div",
            { style: { fontSize: "20px", fontWeight: 700, color: "#4ADE80" } },
            brand.toUpperCase() || "OUR UPGRADE",
          ),
          ...after.map((item, idx) =>
            React.createElement(
              "div",
              { key: idx, style: { display: "flex", gap: "10px", fontSize: "19px", color: "#FFFFFF", fontWeight: 700, lineHeight: 1.35 } },
              React.createElement("span", { style: { color: "#4ADE80", fontWeight: 700 } }, "+"),
              React.createElement("span", null, item),
            ),
          ),
        ),
      ),
      React.createElement(
        "div",
        {
          style: {
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            padding: "20px 28px",
            borderRadius: "16px",
            backgroundColor: accentColor,
            color: accentText,
            fontSize: "26px",
            fontWeight: 700,
          },
        },
        v.ctaText,
      ),
    );
  }

  if (v.layout === "review-proof") {
    return React.createElement(
      "div",
      {
        style: {
          width: `${width}px`,
          height: `${height}px`,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#FAF8F5",
          color: "#111827",
          fontFamily: "Inter",
          padding: `${padY}px ${padX}px`,
        },
      },
      React.createElement(
        "div",
        { style: { display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" } },
        React.createElement(
          "div",
          {
            style: {
              display: "flex",
              padding: "10px 22px",
              borderRadius: "999px",
              backgroundColor: "#111827",
              color: "#FFFFFF",
              fontSize: "20px",
              fontWeight: 700,
            },
          },
          v.badge,
        ),
        React.createElement(
          "div",
          { style: { fontSize: "20px", fontWeight: 700, color: "#6B7280" } },
          brand,
        ),
      ),
      renderVisualBox(imgSrc, isStory ? 720 : isPortrait ? 500 : 380, brand, "VERIFIED IN-STOCK PRODUCT", false),
      React.createElement(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            padding: "28px 30px",
            borderRadius: "22px",
            backgroundColor: "#FFFFFF",
            border: "1px solid rgba(17,24,39,0.12)",
          },
        },
        React.createElement(
          "div",
          { style: { fontSize: isStory ? "40px" : "32px", fontWeight: 700, lineHeight: 1.28, color: "#111827" } },
          v.headline,
        ),
        React.createElement(
          "div",
          { style: { fontSize: "22px", color: "#4B5563", lineHeight: 1.4 } },
          v.subcopy,
        ),
      ),
      React.createElement(
        "div",
        {
          style: {
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            padding: "20px 28px",
            borderRadius: "16px",
            backgroundColor: "#111827",
            color: "#FFFFFF",
            fontSize: "26px",
            fontWeight: 700,
          },
        },
        v.ctaText,
      ),
    );
  }

  if (v.layout === "benefit-callout") {
    const points = (v.calloutPoints || []).slice(0, 3);
    return React.createElement(
      "div",
      {
        style: {
          width: `${width}px`,
          height: `${height}px`,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: bgColor,
          color: textColor,
          fontFamily: "Inter",
          padding: `${padY}px ${padX}px`,
        },
      },
      React.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "12px", width: "100%" } },
        React.createElement(
          "div",
          { style: { fontSize: "20px", fontWeight: 700, color: accentColor, letterSpacing: "1px" } },
          v.badge,
        ),
        React.createElement(
          "div",
          { style: { fontSize: isStory ? "52px" : "42px", fontWeight: 700, lineHeight: 1.15 } },
          v.headline,
        ),
      ),
      renderVisualBox(imgSrc, isStory ? 560 : isPortrait ? 390 : 290, brand, v.badge, true),
      React.createElement(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "12px", width: "100%" } },
        ...points.map((pt, i) =>
          React.createElement(
            "div",
            {
              key: i,
              style: {
                display: "flex",
                alignItems: "center",
                gap: "16px",
                padding: "16px 20px",
                borderRadius: "14px",
                backgroundColor: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.1)",
              },
            },
            React.createElement(
              "div",
              {
                style: {
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "center",
                  width: "38px",
                  height: "38px",
                  borderRadius: "999px",
                  backgroundColor: accentColor,
                  color: accentText,
                  fontSize: "18px",
                  fontWeight: 700,
                },
              },
              `0${i + 1}`,
            ),
            React.createElement(
              "div",
              { style: { fontSize: "22px", fontWeight: 700, color: "#FFFFFF" } },
              pt,
            ),
          ),
        ),
      ),
      React.createElement(
        "div",
        {
          style: {
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            padding: "20px 28px",
            borderRadius: "16px",
            backgroundColor: accentColor,
            color: accentText,
            fontSize: "26px",
            fontWeight: 700,
          },
        },
        v.ctaText,
      ),
    );
  }

  return React.createElement(
    "div",
    {
      style: {
        width: `${width}px`,
        height: `${height}px`,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: bgColor,
        color: "#FFFFFF",
        fontFamily: "Inter",
        position: "relative",
        overflow: "hidden",
      },
    },
    imgSrc
      ? React.createElement("img", {
          src: imgSrc,
          style: {
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
          },
        })
      : null,
    React.createElement("div", {
      style: {
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        display: "flex",
        backgroundImage:
          "linear-gradient(180deg, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0.16) 42%, rgba(0,0,0,0.88) 100%)",
      },
    }),
    React.createElement(
      "div",
      {
        style: {
          position: "relative",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          width: "100%",
          boxSizing: "border-box",
          padding: `${padY}px ${padX}px 0 ${padX}px`,
        },
      },
      React.createElement(
        "div",
        {
          style: {
            display: "flex",
            padding: "12px 24px",
            borderRadius: "999px",
            backgroundColor: accentColor,
            color: accentText,
            fontSize: "22px",
            fontWeight: 700,
          },
        },
        v.badge,
      ),
      React.createElement(
        "div",
        { style: { fontSize: "22px", fontWeight: 700, color: "rgba(255,255,255,0.85)" } },
        brand,
      ),
    ),
    React.createElement(
      "div",
      {
        style: {
          position: "relative",
          display: "flex",
          flexDirection: "column",
          gap: "20px",
          width: "100%",
          boxSizing: "border-box",
          padding: `0 ${padX}px ${padY}px ${padX}px`,
        },
      },
      React.createElement(
        "div",
        { style: { fontSize: isStory ? "62px" : "52px", fontWeight: 700, lineHeight: 1.12 } },
        v.headline,
      ),
      React.createElement(
        "div",
        { style: { fontSize: "26px", color: "rgba(255,255,255,0.9)", lineHeight: 1.38 } },
        v.subcopy,
      ),
      React.createElement(
        "div",
        {
          style: {
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            padding: "22px 32px",
            borderRadius: "16px",
            backgroundColor: accentColor,
            color: accentText,
            fontSize: "28px",
            fontWeight: 700,
          },
        },
        v.ctaText,
      ),
    ),
  );
}

function buildSlideElement(
  slide: CarouselSlide,
  total: number,
  format: AdFormat,
  imgSrc: string | null,
  brand: string,
): React.ReactElement {
  const { width, height } = getDimensions(format);
  const isStory = format === "9:16";
  const padX = isStory ? 60 : 52;
  const padTop = isStory ? 92 : 56;
  const padBottom = isStory ? 160 : 68;

  return React.createElement(
    "div",
    {
      style: {
        width: `${width}px`,
        height: `${height}px`,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#0E1016",
        color: "#FFFFFF",
        fontFamily: "Inter",
        position: "relative",
        overflow: "hidden",
      },
    },
    imgSrc
      ? React.createElement("img", {
          src: imgSrc,
          style: {
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
          },
        })
      : null,
    React.createElement("div", {
      style: {
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        display: "flex",
        backgroundImage:
          "linear-gradient(180deg, rgba(0,0,0,0.52) 0%, rgba(0,0,0,0.16) 40%, rgba(0,0,0,0.88) 100%)",
      },
    }),
    React.createElement(
      "div",
      {
        style: {
          position: "relative",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          width: "100%",
          boxSizing: "border-box",
          padding: `${padTop}px ${padX}px 0 ${padX}px`,
        },
      },
      React.createElement(
        "div",
        {
          style: {
            display: "flex",
            padding: "8px 20px",
            borderRadius: "999px",
            backgroundColor: "rgba(255,255,255,0.16)",
            fontSize: "20px",
            fontWeight: 700,
          },
        },
        slide.badge,
      ),
      React.createElement(
        "div",
        { style: { fontSize: "20px", fontWeight: 700, color: "rgba(255,255,255,0.82)" } },
        `${slide.index + 1}/${total}`,
      ),
    ),
    React.createElement(
      "div",
      {
        style: {
          position: "relative",
          display: "flex",
          flexDirection: "column",
          gap: "18px",
          width: "100%",
          boxSizing: "border-box",
          padding: `0 ${padX}px ${padBottom}px ${padX}px`,
        },
      },
      React.createElement(
        "div",
        { style: { fontSize: isStory ? "56px" : "48px", fontWeight: 700, lineHeight: 1.15 } },
        slide.headline,
      ),
      React.createElement(
        "div",
        { style: { fontSize: "28px", color: "rgba(255,255,255,0.9)", lineHeight: 1.4 } },
        slide.subcopy,
      ),
      React.createElement(
        "div",
        {
          style: {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            width: "100%",
            paddingTop: "16px",
            borderTop: "1px solid rgba(255,255,255,0.22)",
            fontSize: "20px",
            color: "rgba(255,255,255,0.8)",
          },
        },
        React.createElement("div", null, brand),
        React.createElement(
          "div",
          { style: { fontWeight: 700 } },
          slide.index < total - 1 ? "Swipe ->" : "Shop Now ->",
        ),
      ),
    ),
  );
}

async function renderElementToPng(
  element: React.ReactElement,
  format: AdFormat,
): Promise<Buffer> {
  const { width, height } = getDimensions(format);
  const fonts = await loadFonts();
  const svg = await satori(element, { width, height, fonts });
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: width } });
  return Buffer.from(resvg.render().asPng());
}

export async function renderVariantPng(opts: {
  variant: AdCreativeVariant;
  format: AdFormat;
  imageUrl?: string | null;
  brand?: string;
}): Promise<Buffer> {
  const imgSrc = await resolveRemoteImageDataUrl(opts.imageUrl);
  const el = buildVariantElement(
    opts.variant,
    opts.format,
    imgSrc,
    (opts.brand || "STORE").slice(0, 28),
  );
  return renderElementToPng(el, opts.format);
}

export async function renderSlidePng(opts: {
  slide: CarouselSlide;
  totalSlides: number;
  format: AdFormat;
  imageUrl?: string | null;
  brand?: string;
}): Promise<Buffer> {
  const imgSrc = await resolveRemoteImageDataUrl(opts.imageUrl);
  const el = buildSlideElement(
    opts.slide,
    opts.totalSlides,
    opts.format,
    imgSrc,
    (opts.brand || "STORE").slice(0, 28),
  );
  return renderElementToPng(el, opts.format);
}

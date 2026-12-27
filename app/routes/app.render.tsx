import JSZip from "jszip";
import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import type {
  AdCopyPack,
  AdCreativeVariant,
  AdFormat,
  CarouselSlide,
} from "../services/creative-engine.server";
import { renderSlidePng, renderVariantPng } from "../services/renderer.server";

function safeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "product"
  );
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const batchId = url.searchParams.get("batchId") || "";
  const kind = url.searchParams.get("kind") || "variant";
  const index = Number(url.searchParams.get("index") || "0");
  const download = url.searchParams.get("download") === "1";

  if (!batchId) {
    return new Response("Missing batchId", { status: 400 });
  }

  const batch = await prisma.creativeBatch.findFirst({
    where: { id: batchId, shop: session.shop },
  });
  if (!batch) {
    return new Response("Creative batch not found", { status: 404 });
  }

  const format = (
    batch.format === "9:16" || batch.format === "4:5" ? batch.format : "1:1"
  ) as AdFormat;
  const variants = JSON.parse(batch.variantsJson) as AdCreativeVariant[];
  const slides = JSON.parse(batch.slidesJson) as CarouselSlide[];
  const adCopy = JSON.parse(batch.adCopyJson) as AdCopyPack;
  const brand = session.shop.replace(/\.myshopify\.com$/i, "").toUpperCase();
  const slug = safeSlug(batch.productTitle);

  if (kind === "zip") {
    const zip = new JSZip();
    const adsFolder = zip.folder("01-static-ads");
    const slidesFolder = zip.folder("02-carousel-slides");

    const [variantBuffers, slideBuffers] = await Promise.all([
      Promise.all(
        variants.map((v) =>
          renderVariantPng({
            variant: v,
            format,
            imageUrl: batch.productImage,
            brand,
          }),
        ),
      ),
      Promise.all(
        slides.map((s) =>
          renderSlidePng({
            slide: s,
            totalSlides: slides.length,
            format: format === "1:1" ? "4:5" : format,
            imageUrl: batch.productImage,
            brand,
          }),
        ),
      ),
    ]);

    variantBuffers.forEach((buf, idx) => {
      adsFolder?.file(`${slug}-ad-${idx + 1}-${variants[idx]?.layout || "card"}.png`, buf);
    });
    slideBuffers.forEach((buf, idx) => {
      slidesFolder?.file(`${slug}-slide-${idx + 1}.png`, buf);
    });

    const copyTxt = [
      `PRODUCT: ${batch.productTitle}`,
      `FORMAT: ${format}`,
      `LIVE STOCK AT GENERATION: ${batch.inventoryCount}`,
      "",
      "=== META PRIMARY TEXT ===",
      adCopy.metaPrimaryText,
      "",
      "=== META HEADLINE ===",
      adCopy.metaHeadline,
      "",
      "=== TIKTOK / REELS CAPTION ===",
      adCopy.tiktokCaption,
      "",
      "=== HASHTAGS ===",
      adCopy.hashtags.join(" "),
    ].join("\n");
    zip.file("03-ad-copy.txt", copyTxt);

    const zipBuf = await zip.generateAsync({ type: "nodebuffer" });
    return new Response(new Uint8Array(zipBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${slug}-ad-pack.zip"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  if (kind === "slide") {
    const slide = slides[index];
    if (!slide) return new Response("Slide index out of range", { status: 404 });
    const png = await renderSlidePng({
      slide,
      totalSlides: slides.length,
      format: format === "1:1" ? "4:5" : format,
      imageUrl: batch.productImage,
      brand,
    });
    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        ...(download
          ? { "Content-Disposition": `attachment; filename="${slug}-slide-${index + 1}.png"` }
          : {}),
        "Cache-Control": "private, max-age=30",
      },
    });
  }

  const variant = variants[index];
  if (!variant) return new Response("Variant index out of range", { status: 404 });
  const png = await renderVariantPng({
    variant,
    format,
    imageUrl: batch.productImage,
    brand,
  });

  return new Response(new Uint8Array(png), {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      ...(download
        ? { "Content-Disposition": `attachment; filename="${slug}-ad-${index + 1}.png"` }
        : {}),
      "Cache-Control": "private, max-age=30",
    },
  });
};

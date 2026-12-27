export default function PrivacyPolicy() {
  return (
    <main
      style={{
        maxWidth: 760,
        margin: "48px auto",
        padding: "0 24px",
        fontFamily: "Inter, system-ui, sans-serif",
        lineHeight: 1.7,
        color: "#111827",
      }}
    >
      <h1>Privacy Policy — StockProof Ads</h1>
      <p>Effective Date: December 27, 2026</p>
      <h2>1. Data We Access</h2>
      <p>
        StockProof Ads requests only the <code>read_products</code> permission from your Shopify
        store to read active product titles, descriptions, pricing, images, and inventory counts
        so you can generate ad creatives for in-stock products.
      </p>
      <h2>2. Customer Personal Data</h2>
      <p>
        StockProof Ads does <strong>not</strong> access, collect, or store customer personal
        identifiable information (PII), customer orders, or payment card data.
      </p>
      <h2>3. Data Storage &amp; Deletion</h2>
      <p>
        We store only your shop domain, active subscription plan usage counters, and ad creative
        configurations you generate inside the app. When you uninstall StockProof Ads or trigger
        a Shopify <code>shop/redact</code> request, all associated shop data is permanently deleted.
      </p>
      <h2>4. Contact</h2>
      <p>For privacy inquiries, contact support via your Shopify Partner listing.</p>
    </main>
  );
}

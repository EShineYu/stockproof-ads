import type { LoaderFunctionArgs } from "react-router";
import { Form, redirect, useLoaderData } from "react-router";

import { login } from "../../shopify.server";
import styles from "./styles.module.css";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return { showForm: Boolean(login) };
};

export default function IndexLanding() {
  const { showForm } = useLoaderData<typeof loader>();

  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>StockProof Ads</h1>
        <p className={styles.text}>
          Turn live in-stock Shopify products and real buyer reviews into policy-checked Meta,
          TikTok, and Pinterest ad creatives in 60 seconds.
        </p>
        {showForm && (
          <Form className={styles.form} method="post" action="/auth/login">
            <label className={styles.label}>
              <span>Shop domain</span>
              <input
                className={styles.input}
                type="text"
                name="shop"
                placeholder="your-store.myshopify.com"
              />
              <span>Enter your .myshopify.com domain to open the embedded studio</span>
            </label>
            <button className={styles.button} type="submit">
              Open in Shopify Admin
            </button>
          </Form>
        )}
        <ul className={styles.list}>
          <li>
            <strong>Live Stock Guard</strong> — Automatically hides sold-out SKUs so you never burn
            ad budget on out-of-stock products.
          </li>
          <li>
            <strong>Meta &amp; TikTok Policy Check</strong> — Scans headlines and review quotes for
            high-risk cure, miracle, and guarantee claims before you export.
          </li>
          <li>
            <strong>1-Click ZIP Ad Packs</strong> — Export 4 static ads (1:1, 4:5, 9:16), 5
            carousel slides, and ready-to-paste ad copy directly from Shopify Admin.
          </li>
        </ul>
        <p style={{ marginTop: "24px", fontSize: "13px" }}>
          <a href="/privacy">Privacy Policy</a>
        </p>
      </div>
    </div>
  );
}

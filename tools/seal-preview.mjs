// Run `node tools/seal-preview.mjs` after changing public/seal.svg.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";

const seal = readFileSync("public/seal.svg", "base64");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1200 } });
  await page.setContent(`
    <body style="margin: 60px; background: #faf8f2">
      <img width="1080" height="1080" src="data:image/svg+xml;base64,${seal}">
    </body>
  `);
  await page.screenshot({ path: "public/seal-preview.png" });
} finally {
  await browser.close();
}

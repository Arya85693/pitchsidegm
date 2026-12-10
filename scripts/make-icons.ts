/**
 * Render the favicon (public/favicon.svg) to the PNG icons phones use for "Add to Home
 * Screen": 180 px for iPhone, 192 and 512 px for Android. Run after changing the favicon.
 *
 *   npx tsx scripts/make-icons.ts
 */
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

async function main() {
  const svg = readFileSync("public/favicon.svg", "utf8");
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  for (const size of [180, 192, 512]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    // Full-bleed square: phones round the corners themselves.
    const square = svg.replace('rx="6"', 'rx="0"');
    await page.setContent(`<html><body style="margin:0;background:#0E1A14">${square.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`);
    await page.screenshot({ path: `public/icon-${size}.png`, omitBackground: false });
    await page.close();
    console.log(`public/icon-${size}.png`);
  }
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

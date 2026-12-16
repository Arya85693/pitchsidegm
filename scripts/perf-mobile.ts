/**
 * Phase 14: how fast is a first visit on a phone? Emulates a mid-range phone (CPU 4x
 * slower than this machine) on slow 4G (1.6 Mbps down, 0.75 Mbps up, 150 ms latency),
 * with an empty cache, and times what a new player waits for:
 *   1. the title screen,
 *   2. the club list on the new-game page (needs world.json),
 *   3. "Take charge" until the dashboard (the save is built in the worker), after 8 s
 *      spent choosing a club,
 *   4. "Continue" to the first match day.
 *
 *   npx tsx scripts/perf-mobile.ts [baseUrl]
 */
import { chromium } from "playwright-core";
import { skipTour, toMatchday } from "./lib/nav";

const base = process.argv[2] ?? "http://localhost:4173";

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));
  page.on("console", (m) => m.type() === "error" && console.log("  console error:", m.text()));
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  let bytes = 0;
  cdp.on("Network.loadingFinished", (e: { encodedDataLength: number }) => { bytes += e.encodedDataLength; });

  const time = async (label: string, fn: () => Promise<unknown>) => {
    const t0 = Date.now();
    await fn();
    const s = (Date.now() - t0) / 1000;
    console.log(`${label.padEnd(34)} ${s.toFixed(1)} s   (${(bytes / 1e6).toFixed(2)} MB transferred so far)`);
    return s;
  };

  await time("1. title screen ready", async () => {
    await page.goto(base);
    await page.getByRole("link", { name: "New game", exact: true }).waitFor();
  });
  const fcp = await page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0);
  console.log(`   first contentful paint            ${(fcp / 1000).toFixed(1)} s`);
  await time("2. club list on new-game page", async () => {
    await page.getByRole("link", { name: "New game", exact: true }).click();
    try {
      await page.locator(".picker-card").waitFor({ timeout: 120_000 });
    } catch (e) {
      await page.screenshot({ path: "test-results/perf-stuck.png" });
      throw e;
    }
  });
  // A player spends a few seconds choosing; the full world downloads meanwhile.
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Arsenal"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.waitForTimeout(8000);
  await time("3. Take charge → dashboard", async () => {
    await page.getByRole("button", { name: "Take charge" }).click();
    await page.waitForURL("**/dashboard", { timeout: 180_000 });
    await skipTour(page);
  });
  await time("4. Continue → first match day", async () => {
    // Continue stops early when something needs the manager (a bid), so press it until match day.
    await toMatchday(page);
  });
  await browser.close();
}

main().catch(async (e) => {
  console.error(e);
  process.exit(1);
});

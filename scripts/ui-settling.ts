/**
 * Surprise seasons in the browser: starts a Manchester United save, plays into the
 * season, and checks that this summer's signings show how they are settling in on their
 * player pages once they have played a few league games.
 *
 *   npx tsx scripts/ui-settling.ts [baseUrl] [outDir]
 */
import { chromium, type Page } from "playwright-core";
import { openTab } from "./lib/nav";
import { skipTour } from "./lib/nav";

const [base = "http://localhost:4180", out = "test-results/ui-settling"] = process.argv.slice(2);
const NOTES = /hit the ground running|settled in well|Settling in as expected|Taking time to settle|Struggling to adapt/;

async function idle(page: Page) {
  await page.waitForFunction(() => ![...document.querySelectorAll("header button")].some((b) => (b as HTMLButtonElement).disabled), null, { timeout: 300_000 });
  await page.waitForTimeout(400);
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));

  await page.goto(`${base}/new`);
  await page.getByText("Pick your club").waitFor();
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Manchester United"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await skipTour(page);
  await idle(page);

  // Play about eight league matches: quick-sim match days, continue on other days.
  for (let played = 0, i = 0; played < 8 && i < 80; i++) {
    const quick = page.getByRole("button", { name: "Quick sim" });
    if (await quick.isVisible()) {
      await quick.click();
      played++;
    } else {
      await page.getByRole("button", { name: "Continue", exact: true }).click();
    }
    await idle(page);
    if (!page.url().includes("/dashboard")) await page.goto(`${base}/dashboard`);
  }

  await openTab(page, "Squad");
  await page.getByRole("tab", { name: "Squad list" }).click();
  await page.waitForTimeout(600);
  const links = await page.locator('[data-squad-list] a[href^="/player/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")!))]);
  const found: string[] = [];
  for (const href of links) {
    await page.goto(`${base}${href}`);
    await page.locator("h1").first().waitFor();
    const text = await page.locator("main").innerText();
    const m = text.match(NOTES);
    if (m) {
      found.push(`${(await page.locator("h1").first().innerText()).trim()}: ${m[0]}`);
      if (found.length === 1) await page.screenshot({ path: `${out}/01-settling-note.png` });
    }
  }
  console.log(`squad players checked: ${links.length}; with a settling note: ${found.length}`);
  for (const f of found) console.log(`  ${f}`);
  console.log(errors.length ? `errors:\n  ${errors.join("\n  ")}` : "no page errors");
  const ok = found.length > 0 && errors.length === 0;
  console.log(ok ? "all checks passed" : "check failed");
  await browser.close();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

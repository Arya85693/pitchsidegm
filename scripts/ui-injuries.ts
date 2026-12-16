/**
 * The injury report: starts a Manchester United save (real injuries at the start), checks
 * the dashboard's squad status rows open the report on the right player, plays a few
 * matches so in-game injuries appear too, and checks the page on a phone.
 *
 *   npx tsx scripts/ui-injuries.ts [baseUrl] [outDir]
 */
import { chromium, type Page } from "playwright-core";
import { skipTour } from "./lib/nav";

const [base = "http://localhost:4180", out = "test-results/ui-injuries"] = process.argv.slice(2);

async function idle(page: Page) {
  await page.waitForFunction(() => ![...document.querySelectorAll("header button")].some((b) => (b as HTMLButtonElement).disabled), null, { timeout: 120_000 });
  await page.waitForTimeout(400);
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));

  await page.goto(`${base}/new`);
  await page.getByText("Pick your club").waitFor();
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Manchester United"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await skipTour(page);
  await page.waitForTimeout(800);

  const status = page.getByRole("region", { name: "Your club at a glance" });
  await status.screenshot({ path: `${out}/01-squad-status.png` });
  const rows = status.locator("a[href^='/injuries#']");
  console.log(`squad status rows: ${await rows.count()}`);
  for (const t of await rows.allInnerTexts()) console.log(`  ${t.replace(/\n+/g, " | ")}`);

  // Every name sits on one line: its box is one line tall.
  const tall = await status.locator("a[href^='/injuries#'].truncate").evaluateAll((els) =>
    els.filter((e) => e.getBoundingClientRect().height > parseFloat(getComputedStyle(e).lineHeight) * 1.5).map((e) => e.textContent),
  );
  console.log(`names wrapping onto two lines: ${tall.length ? tall.join(", ") : "none"}`);

  if (await rows.count()) {
    const last = rows.last();
    const href = await last.getAttribute("href");
    await last.click();
    await page.waitForURL("**/injuries**");
    await page.waitForTimeout(800);
    const highlighted = await page.locator(".ring-accent").count();
    console.log(`clicked ${href} -> ${page.url().replace(base, "")}, highlighted cards: ${highlighted}`);
    await page.screenshot({ path: `${out}/02-report-start.png`, fullPage: true });
  }

  // Play some matches so injuries picked up in the game show their match and recovery bar.
  await page.goto(`${base}/dashboard`);
  for (let played = 0, i = 0; played < 8 && i < 30; i++) {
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
  await page.goto(`${base}/injuries`);
  await page.waitForTimeout(800);
  console.log(`after matches: ${await page.locator("[data-injury-report] section").first().innerText()}`);
  console.log(`cards with a recovery bar: ${await page.getByText("Recovery").count()}, with a match link: ${await page.locator("section a[href^='/match/']").count()}`);
  await page.screenshot({ path: `${out}/03-report-later.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  console.log(`phone width check: page is ${wide}px wide on a 390px screen`);
  await page.screenshot({ path: `${out}/04-report-phone.png`, fullPage: true });
  await page.goto(`${base}/dashboard`);
  await page.waitForTimeout(800);
  await status.screenshot({ path: `${out}/05-squad-status-phone.png` });

  console.log(errors.length ? `ERRORS:\n  ${errors.join("\n  ")}` : "no page errors");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

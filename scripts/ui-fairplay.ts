/**
 * Financial rules in the browser: starts a Chelsea save, plays a few match days, and
 * checks the Finances screen shows the club's rules and its position on the rules' books.
 *
 *   npx tsx scripts/ui-fairplay.ts [baseUrl] [outDir]
 */
import { chromium, type Page } from "playwright-core";
import { openTab } from "./lib/nav";
import { skipTour } from "./lib/nav";

const [base = "http://localhost:4180", out = "test-results/ui-fairplay"] = process.argv.slice(2);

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
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Chelsea"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await skipTour(page);
  await idle(page);

  for (let played = 0, i = 0; played < 3 && i < 40; i++) {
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

  await openTab(page, "Finances");
  await page.getByRole("tab", { name: "Rules" }).click();
  const panel = page.locator("section", { has: page.getByRole("heading", { name: "Financial rules" }) });
  await panel.waitFor();
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/01-financial-rules.png`, fullPage: true });
  const text = await panel.innerText();
  const checks = {
    "names the Premier League rules": /Premier League squad cost rules/.test(text),
    "says owner money doesn't count": /Owner money doesn't count/.test(text),
    "shows the result so far": /Result on the rules' books/.test(text),
    "no page errors": errors.length === 0,
  };
  for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  for (const e of errors) console.log(`  ${e}`);
  await browser.close();
  if (Object.values(checks).some((ok) => !ok)) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

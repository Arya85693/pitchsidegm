/**
 * UI check for Phase 10: start a save, play a couple of weeks, and look at the news centre.
 *
 *   npx tsx scripts/ui-news.ts [baseUrl] [outDir]
 */
import { chromium } from "playwright-core";
import { openTab } from "./lib/nav";
import { skipTour } from "./lib/nav";

const [base = "http://localhost:4173", out = "test-results/ui-news"] = process.argv.slice(2);

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()} ${m.location().url}`));
  const shot = async (name: string) => {
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    console.log("screenshot", name);
  };

  await page.goto(`${base}/new`);
  await page.getByText("Pick your club").waitFor();
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Arsenal"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await skipTour(page);

  // Play about a month: quick-sim the user's matches, otherwise move on a week.
  for (let i = 0; i < 8; i++) {
    // Wait until the last day has finished playing (the header's buttons are disabled while it runs).
    await page.waitForFunction(() => ![...document.querySelectorAll("header button")].some((b) => (b as HTMLButtonElement).disabled), null, { timeout: 300_000 }).catch(() => {});
    const quick = page.getByRole("button", { name: "Quick sim" });
    if (await quick.isVisible()) await quick.click();
    else {
      await page.getByRole("button", { name: "More options" }).click();
      await page.getByText("Next week").click();
    }
    await page.waitForTimeout(3500);
  }

  await openTab(page, "News");
  await shot("01-front-page");
  await page.getByRole("button", { name: "Transfers", exact: true }).click();
  await shot("02-transfers-section");
  await page.getByRole("button", { name: "Top stories" }).click();
  await page.locator("h2").first().click();
  await shot("03-article");
  await page.getByText(/Only .* stories/).click();
  await page.getByRole("button", { name: "Top stories" }).click();
  await shot("04-my-club");

  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no page errors");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

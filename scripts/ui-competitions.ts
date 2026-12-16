/**
 * UI check for Phase 12: start a save, simulate the whole season, and look at the cups,
 * the Champions League, a second-tier table and the season-end news.
 *
 *   npx tsx scripts/ui-competitions.ts [baseUrl] [outDir]
 */
import { chromium } from "playwright-core";
import { openTab } from "./lib/nav";
import { skipTour } from "./lib/nav";

const [base = "http://localhost:4173", out = "test-results/ui-competitions"] = process.argv.slice(2);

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

  await openTab(page, "Cups");
  await shot("01-cups-start");

  // A trophy won is celebrated over the page: carry on past it.
  const celebrations = async () => {
    const party = page.locator('[role="dialog"][aria-label$=" won"]');
    for (let k = 0; k < 6 && (await party.first().isVisible()); k++) {
      await party.first().getByRole("button", { name: "Continue" }).click();
      await page.waitForTimeout(500);
    }
  };
  // Simulate to the end of the season; offers for our players can interrupt, so repeat.
  for (let i = 0; i < 12; i++) {
    await celebrations();
    if (await page.getByRole("button", { name: "Start next season" }).isVisible()) break;
    const quick = page.getByRole("button", { name: "Quick sim" });
    if (await quick.isVisible()) {
      await quick.click();
    } else {
      await page.getByRole("button", { name: "More options" }).click();
      await page.getByText("Simulate to end of season").click();
    }
    await page.waitForFunction(() => !document.querySelector("button[disabled]"), null, { timeout: 600_000 }).catch(() => {});
    await page.waitForTimeout(1500);
  }
  await celebrations();
  await openTab(page, "Cups");
  await shot("02-cups-end");
  // The competition is picked from the dropdown on the Cups page.
  const picker = page.getByLabel("Competition");
  const cl = await picker.locator("option", { hasText: "Champions League" }).first().getAttribute("value");
  await picker.selectOption(cl!);
  await page.waitForURL("**/competitions/**");
  await shot("03-champions-league");
  await page.goto(`${base}/table/eng2`);
  await shot("04-championship-table");
  await openTab(page, "News");
  await shot("05-news");

  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no page errors");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

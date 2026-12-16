/**
 * UI smoke test: drives the real app in a headless browser and saves screenshots.
 * Uses the Microsoft Edge already installed on Windows (no browser download).
 *
 *   npm run dev            (in another terminal)
 *   npx tsx scripts/ui-smoke.ts [baseUrl] [outDir]
 */
import { chromium } from "playwright-core";
import { openTab, toMatchday } from "./lib/nav";
import { skipTour } from "./lib/nav";

const base = process.argv[2] ?? "http://localhost:5173";
const out = process.argv[3] ?? "test-results/ui";

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));

  const shot = async (name: string) => {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: false });
    console.log("screenshot", name);
  };

  await page.goto(base);
  await shot("01-home");
  await page.getByRole("link", { name: "New game", exact: true }).click();
  await page.getByText("Pick your club").waitFor();
  await page.waitForTimeout(800);
  await shot("02-new-game");
  const mode = process.env.MODE ?? "season-start";
  if (mode === "live") await page.getByText("Live: today's table").click();
  const club = process.env.CLUB ?? "Arsenal";
  for (let i = 0; i < 40 && (await page.locator(".picker-card").getAttribute("data-club")) !== club; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await skipTour(page);
  await shot("03-dashboard");

  await openTab(page, "Squad");
  await shot("04-squad");

  // Continue to match day, then play the match.
  await toMatchday(page);
  await page.getByRole("button", { name: "Watch match" }).click();
  await page.waitForURL("**/live/**");
  await page.getByRole("button", { name: "8×" }).click();
  await page.getByRole("button", { name: "Kick off" }).click();
  await page.waitForTimeout(6000);
  await shot("05a-live-match");
  await page.getByRole("button", { name: /^Subs/ }).click();
  await shot("05b-live-subs");
  await page.getByRole("button", { name: "Skip to end" }).click();
  // After the full-time whistle the report opens by itself.
  await page.waitForURL("**/match/**", { timeout: 120_000 });
  await shot("05-match-report");

  await openTab(page, "Table");
  await shot("06-table");
  await openTab(page, "Stats");
  await shot("07-leaders");

  const firstPlayer = page.locator("a[href^='/player/']").first();
  if (await firstPlayer.count()) {
    await firstPlayer.click();
    await shot("08-player");
  }

  await openTab(page, "Scout");
  await page.getByLabel("Scouting search").fill("fast left back under 23 under €30M");
  await page.getByRole("button", { name: "Search" }).click();
  await shot("09-scout-query");
  await page.getByLabel("Scouting search").fill("players like Lamine Yamal under $60M");
  await page.getByRole("button", { name: "Search" }).click();
  await shot("10-scout-like");

  if (process.env.FULL_SEASON) {
    await openTab(page, "Home");
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByText("Simulate to end of season").click();
    const t0 = Date.now();
    await page.getByRole("button", { name: /Start next season|Play match/ }).waitFor({ timeout: 600_000 });
    console.log("season sim seconds", ((Date.now() - t0) / 1000).toFixed(1));
    await shot("09-after-season-sim");
  }

  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no page errors");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

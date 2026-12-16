/**
 * UI check for the tutorial: the guided tour on a new save (every stop, then gone after a reload),
 * a first-visit tip (shown once, then remembered), How to play (in the game and from the title
 * screen) and running the tour again from it. Desktop and phone widths.
 *
 *   npx tsx scripts/ui-tutorial.ts [baseUrl] [outDir]
 */
import { chromium } from "playwright-core";
import { openTab } from "./lib/nav";

const [base = "http://localhost:4173", out = "test-results/ui-tutorial"] = process.argv.slice(2);

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors: string[] = [];
  const fail = (m: string) => errors.push(`check: ${m}`);
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()} ${m.location().url}`));
  const shot = async (name: string) => {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log("screenshot", name);
  };

  // The title screen links to How to play.
  await page.goto(base);
  await page.getByRole("link", { name: "How to play" }).click();
  await page.getByRole("heading", { name: "How to play", level: 1 }).waitFor();
  if (await page.getByRole("button", { name: "Run the tour again" }).count()) fail("tour button on the title-screen help page");
  await shot("01-how-to-play-title");

  await page.goto(`${base}/new`);
  await page.getByText("Pick your club").waitFor();
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Arsenal"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });

  // The tour: every stop in turn, each pointing at something on screen.
  const tour = page.getByRole("dialog", { name: "Guided tour" });
  await tour.waitFor({ timeout: 10_000 });
  const count = Number((await tour.locator(".num").textContent())?.match(/of (\d+)/)?.[1]);
  if (count !== 8) fail(`tour has ${count} stops on desktop, expected 8`);
  const titles: string[] = [];
  for (let i = 0; i < count; i++) {
    titles.push((await tour.locator("h2").textContent()) ?? "");
    const hole = await page.locator(".tour-hole").boundingBox();
    if (!hole || hole.width < 10 || hole.height < 10) fail(`stop ${i + 1} points at nothing`);
    if (i === 2) await shot("02-tour-continue");
    await tour.getByRole("button", { name: i === count - 1 ? "Start playing" : "Next" }).click();
  }
  console.log("tour stops:", titles.join(" | "));
  if (await tour.isVisible()) fail("tour still open after the last stop");
  await page.reload();
  await page.waitForTimeout(2500);
  if (await tour.isVisible()) fail("tour came back after a reload");

  // A first-visit tip: shown on the first visit, gone for good after Got it.
  await openTab(page, "Squad");
  const tip = page.getByRole("complementary", { name: "Tip" });
  await tip.waitFor({ timeout: 5_000 }).catch(() => fail("no tip on Squad"));
  await shot("03-squad-tip");
  await tip.getByRole("button", { name: "Got it" }).click();
  await page.reload();
  await page.waitForTimeout(2500);
  if (await tip.isVisible()) fail("Squad tip came back after Got it");

  // How to play in the game, from the ?; it can run the tour again.
  await page.getByRole("link", { name: "How to play" }).first().click();
  await page.waitForURL("**/help");
  await page.getByRole("heading", { name: "How to play", level: 1 }).waitFor();
  await shot("04-how-to-play-game");
  await page.getByRole("button", { name: "Run the tour again" }).click();
  await page.waitForURL("**/dashboard");
  await tour.waitFor({ timeout: 5_000 }).catch(() => fail("tour didn't run again"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  if (await tour.isVisible()) fail("Esc didn't close the tour");

  // Show every tip again brings the Squad tip back.
  await page.goto(`${base}/help`);
  await page.getByRole("button", { name: "Show every tip again" }).click();
  await openTab(page, "Squad");
  await tip.waitFor({ timeout: 5_000 }).catch(() => fail("tips didn't come back"));

  // On a phone: the tour skips what isn't shown (the budget) and keeps the card on screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/help`);
  await page.getByRole("button", { name: "Run the tour again" }).click();
  await tour.waitFor({ timeout: 5_000 });
  const phoneCount = Number((await tour.locator(".num").textContent())?.match(/of (\d+)/)?.[1]);
  if (!(phoneCount < 8)) fail(`phone tour has ${phoneCount} stops, expected the hidden ones skipped`);
  for (let i = 0; i < phoneCount; i++) {
    const card = await page.locator(".tour-card").boundingBox();
    if (!card || card.x < 0 || card.x + card.width > 390 || card.y < 0 || card.y + card.height > 844) fail(`phone stop ${i + 1} card off screen`);
    if (i === 0) await shot("05-phone-tour");
    await tour.getByRole("button", { name: i === phoneCount - 1 ? "Start playing" : "Next" }).click();
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  await page.goto(`${base}/help`);
  await page.waitForTimeout(800);
  const helpWide = await page.evaluate(() => document.documentElement.scrollWidth);
  if (wide > 392 || helpWide > 392) fail(`page wider than the phone (${wide}, ${helpWide})`);
  await shot("06-phone-help");

  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "all checks passed, no page errors");
  await browser.close();
  if (errors.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

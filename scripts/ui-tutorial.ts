/**
 * UI check for the tutorial: the guided tour on a new save (every stop on every page, then gone after
 * a reload; the pages it explained skip their tips),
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

  // The tour: every stop in turn. It opens each page of every section and points at the thing that
  // matters on it; a stop that fell back to the page's link (or to nothing) is reported.
  const tour = page.getByRole("dialog", { name: "Guided tour" });
  await tour.waitFor({ timeout: 10_000 });
  const card = page.locator(".tour-card");
  await card.waitFor();
  const count = Number((await card.locator(".num").textContent())?.match(/of (\d+)/)?.[1]);
  if (!(count >= 25)) fail(`tour has ${count} stops on desktop, expected every page`);
  const titles: string[] = [];
  const paths = new Set<string>();
  for (let i = 0; i < count; i++) {
    await card.waitFor();
    await page.waitForTimeout(350);
    const title = (await card.locator("h2").textContent()) ?? "";
    const pointing = (await tour.getAttribute("data-pointing")) ?? "";
    const path = new URL(page.url()).pathname;
    paths.add(path);
    titles.push(`${title} [${path} -> ${pointing || "nothing"}]`);
    const hole = await page.locator(".tour-hole").boundingBox();
    if (!hole || hole.width < 10 || hole.height < 10) fail(`stop ${i + 1} (${title}) points at nothing`);
    else if (pointing.startsWith("tab:")) fail(`stop ${i + 1} (${title}) fell back to the page link`);
    const box = await card.boundingBox();
    if (!box || box.y < 0 || box.y + box.height > 1000) fail(`stop ${i + 1} (${title}) card off screen`);
    if ([2, 8, 9, 20, 22].includes(i)) await shot(`02-tour-${String(i + 1).padStart(2, "0")}`);
    await tour.getByRole("button", { name: i === count - 1 ? "Start playing" : "Next" }).click();
  }
  console.log("tour stops:\n  " + titles.join("\n  "));
  for (const p of ["/dashboard", "/squad", "/training", "/contracts", "/fixtures", "/table", "/transfers", "/scout", "/finances", "/save"]) {
    if (!paths.has(p)) fail(`the tour never opened ${p}`);
  }
  await page.waitForURL("**/dashboard", { timeout: 5_000 }).catch(() => fail("the tour didn't end on Home"));
  if (await tour.isVisible()) fail("tour still open after the last stop");
  await page.reload();
  await page.waitForTimeout(2500);
  if (await tour.isVisible()) fail("tour came back after a reload");

  // The tour explained Squad, so its tip doesn't repeat it.
  const tip = page.getByRole("complementary", { name: "Tip" });
  await openTab(page, "Squad");
  await page.waitForTimeout(1200);
  if (await tip.isVisible()) fail("Squad tip shown after the tour explained the page");

  // A first-visit tip: shown on the first visit, gone for good after Got it.
  await page.goto(`${base}/help`);
  await page.getByRole("button", { name: "Show every tip again" }).click();
  await openTab(page, "Squad");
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
  await page.locator(".tour-card").waitFor();
  const phoneCount = Number((await tour.locator(".num").textContent())?.match(/of (\d+)/)?.[1]);
  if (!(phoneCount < count)) fail(`phone tour has ${phoneCount} stops, expected the hidden ones skipped`);
  for (let i = 0; i < phoneCount; i++) {
    await page.locator(".tour-card").waitFor();
    await page.waitForTimeout(300);
    const box = await page.locator(".tour-card").boundingBox();
    if (!box || box.x < 0 || box.x + box.width > 390 || box.y < 0 || box.y + box.height > 844) fail(`phone stop ${i + 1} card off screen`);
    const hole = await page.locator(".tour-hole").boundingBox();
    if (!hole) fail(`phone stop ${i + 1} points at nothing`);
    if ([0, 8, 20].includes(i)) await shot(`05-phone-tour-${i + 1}`);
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

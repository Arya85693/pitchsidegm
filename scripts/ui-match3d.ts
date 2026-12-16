/**
 * The 3D match view: a desktop starts a watched match in 3D, the match plays (the clock moves, the
 * score and feed update), every camera draws, switching to the 2D board and back works mid-match,
 * and the Save page's "Match view" setting is what the next match opens with.
 *
 *   npx tsx scripts/ui-match3d.ts [baseUrl] [outDir]
 */
import { chromium, type Page } from "playwright-core";
import { mkdirSync } from "node:fs";
import { toMatchday, openTab } from "./lib/nav";
import { skipTour } from "./lib/nav";

const [base = "http://localhost:4180", out = "test-results/ui-match3d"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const clock = (page: Page) => page.locator(".card").first().locator("span.num.rounded").innerText();

/** Is the 3D canvas drawing something other than one flat colour? */
async function drawn(page: Page): Promise<boolean> {
  const shot = await page.locator('canvas[aria-label="3D view of the match"]').screenshot();
  // A flat picture compresses to almost nothing; a pitch with players, stands and lines does not.
  return shot.length > 40_000;
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/WebGL|GPU stall|GL Driver/i.test(m.text()) && errors.push(`console: ${m.text()}`));
  const fail = (msg: string) => { errors.push(`check: ${msg}`); console.log(`FAIL ${msg}`); };

  await page.goto(`${base}/new`);
  await page.getByText("Pick your club").waitFor();
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Arsenal"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await skipTour(page);
  await toMatchday(page);
  await page.getByRole("button", { name: "Watch match" }).click();
  await page.waitForURL("**/live/**");

  // 1. A desktop opens in 3D.
  const canvas3d = page.locator('canvas[aria-label="3D view of the match"]');
  await canvas3d.waitFor({ timeout: 30_000 }).catch(() => fail("the match did not open in 3D"));
  await page.waitForTimeout(3500); // the kick at the screen
  await page.screenshot({ path: `${out}/01-kickoff.png` });
  if (!(await drawn(page))) fail("the 3D view draws nothing");

  // 2. It plays: at 8× the clock moves and the feed fills.
  await page.getByRole("button", { name: "8×" }).click();
  await page.getByRole("button", { name: "Kick off" }).click();
  const t0 = Date.now();
  await page.waitForTimeout(20_000);
  const c1 = await clock(page);
  console.log(`after ${Math.round((Date.now() - t0) / 1000)} s at 8×: clock ${c1}`);
  if (/^0'|^1'/.test(c1)) fail(`the clock hardly moved in 3D (${c1})`);
  await page.screenshot({ path: `${out}/02-playing.png` });

  // 3. Every camera.
  const cams = page.locator("select").filter({ has: page.locator('option[value="tactical"]') }).first();
  for (const c of ["tactical", "goal", "top", "broadcast"]) {
    await cams.selectOption(c);
    await page.waitForTimeout(2500);
    await canvas3d.screenshot({ path: `${out}/03-camera-${c}.png` });
    if (!(await drawn(page))) fail(`the ${c} camera draws nothing`);
  }

  // 4. To the 2D board and back, mid-match.
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page.waitForTimeout(3000);
  const c2 = await clock(page);
  const board = await page.locator("canvas:not([aria-label])").count();
  console.log(`2D: board ${board ? "shown" : "missing"}, clock ${c2}`);
  if (!board || (await canvas3d.count())) fail("switching to 2D did not show the board");
  await page.screenshot({ path: `${out}/04-2d.png` });
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await canvas3d.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(3000);
  console.log(`back to 3D: clock ${await clock(page)}`);
  await page.screenshot({ path: `${out}/05-3d-again.png` });

  // 5. The match screen: controls on one line, line-ups beside the feed, full screen in 3D and 2D.
  const bar = page.locator(".card").filter({ has: page.getByRole("button", { name: "Skip to end" }) }).first();
  const barBox = await bar.boundingBox();
  console.log(`controls bar ${Math.round(barBox?.height ?? 0)} px high`);
  if (!barBox || barBox.height > 64) fail("the controls wrap onto a second line");
  if (!(await page.locator("p.label", { hasText: /^Line-ups$/ }).isVisible())) fail("no line-ups beside the feed");
  for (const v of ["3D", "2D"]) {
    await page.getByRole("button", { name: v, exact: true }).click();
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: "Full screen" }).click();
    await page.waitForTimeout(2000);
    const pitch = page.locator(v === "3D" ? 'canvas[aria-label="3D view of the match"]' : "canvas:not([aria-label])");
    const box = await pitch.boundingBox();
    await page.screenshot({ path: `${out}/05-fullscreen-${v.toLowerCase()}.png` });
    console.log(`${v} full screen: pitch ${Math.round(box?.width ?? 0)}x${Math.round(box?.height ?? 0)}`);
    if (!box || box.height < 700) fail(`${v} full screen does not fill the screen`);
    await page.getByRole("button", { name: "Leave full screen" }).click();
    await page.waitForTimeout(800);
  }

  // 6. Finish the match.
  await page.getByRole("button", { name: "Skip to end" }).click();
  await page.waitForURL("**/match/**", { timeout: 60_000 });

  // 7. The Save page setting: 2D, and the next match opens on the board.
  await openTab(page, "Save");
  await page.getByRole("heading", { name: "Match view" }).waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "2D board" }).click();
  await page.locator("section, div").filter({ has: page.getByRole("heading", { name: "Match view" }) }).last().screenshot({ path: `${out}/06-setting.png` });
  const stored = await page.evaluate(() => localStorage.getItem("pgm-match-view"));
  console.log(`Save page set the view to ${stored}`);
  if (stored !== "2d") fail("the Save page did not store the match view");
  await page.goto(`${base}/dashboard`);
  await toMatchday(page);
  await page.getByRole("button", { name: "Watch match" }).click();
  await page.waitForURL("**/live/**");
  await page.waitForTimeout(1500);
  const opened3d = await canvas3d.count();
  console.log(`next match opens in ${opened3d ? "3D" : "2D"}`);
  if (opened3d) fail("the next match ignored the 2D setting");

  console.log(errors.length ? `PROBLEMS:\n  ${errors.join("\n  ")}` : "all checks passed, no page errors");
  await browser.close();
  process.exit(errors.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });

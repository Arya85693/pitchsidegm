/**
 * Three screens in one run: searching for players by name on Find players, the scorers
 * and assists under the live match score and in the match report, and deleting the save
 * from the Save tab (it must stay deleted after a reload).
 *
 *   npx tsx scripts/ui-match-extras.ts [baseUrl] [outDir]
 */
import { chromium, type Page } from "playwright-core";
import { skipTour } from "./lib/nav";

const [base = "http://localhost:4180", out = "test-results/ui-match-extras"] = process.argv.slice(2);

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
  const fail = (msg: string) => { errors.push(`check: ${msg}`); console.log(`FAIL ${msg}`); };

  await page.goto(`${base}/new`);
  await page.getByText("Pick your club").waitFor();
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Arsenal"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await skipTour(page);

  // 1. Search by name.
  for (const [text, expect] of [["saka", "Bukayo Saka"], ["sesko", "Benjamin Šeško"], ["odegaard", "Martin Ødegaard"], ["bruno", "Bruno"]] as const) {
    await page.goto(`${base}/scout?q=${encodeURIComponent(text)}`);
    await page.getByRole("heading", { name: "Find players" }).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(300);
    const table = page.locator("section", { has: page.getByRole("heading", { name: /Players named/ }) });
    const names = (await table.locator("a[href^='/player/']").allInnerTexts()).slice(0, 4);
    console.log(`search "${text}": ${names.join(", ") || "(none)"}`);
    if (!names.some((n) => n.includes(expect))) fail(`"${text}" should find ${expect}`);
  }
  await page.screenshot({ path: `${out}/01-search-name.png` });
  await page.goto(`${base}/scout?q=${encodeURIComponent("fast left back under 23")}`);
  await page.getByRole("heading", { name: "Find players" }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(300);
  const plain = await page.getByRole("heading", { name: /Players named/ }).count();
  const rows = await page.locator("[data-scout-result]").count();
  console.log(`search "fast left back under 23": name table ${plain ? "shown" : "not shown"}, ${rows} results`);
  if (plain || rows === 0) fail("a plain-English search should still work as before");

  // 2. Scorers and assists: play matches until one has a goal.
  await page.goto(`${base}/dashboard`);
  let reported = false;
  for (let i = 0; i < 12 && !reported; i++) {
    if (!(await page.getByRole("button", { name: "Watch match" }).isVisible())) {
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await idle(page);
      continue;
    }
    await page.getByRole("button", { name: "Watch match" }).click();
    await page.waitForURL("**/live/**");
    await page.getByRole("button", { name: "Skip to end" }).click();
    await page.getByRole("button", { name: "Match report" }).waitFor({ timeout: 30_000 });
    // The scoreboard is the first card; the scorers, once there are any, sit in the card under it.
    const text = (await page.locator(".card").first().innerText()).replace(/\n+/g, " | ");
    const board = page.locator(".card.grid-cols-2").first();
    const goals = (await board.count()) ? await board.locator("li").count() : 0;
    console.log(`live full time: ${text}`);
    if (goals > 0) {
      await board.screenshot({ path: `${out}/02-live-scorers.png` });
      if (!(await board.getByText(/Assist:/).count())) console.log("  (no assisted goal in this match)");
    }
    // After the full-time whistle the report opens by itself.
    await page.waitForURL("**/match/**", { timeout: 60_000 });
    await page.waitForTimeout(600);
    if (goals > 0) {
      await page.locator("section.card").first().screenshot({ path: `${out}/03-report-scorers.png` });
      const reportGoals = await page.locator("section.card").first().locator("li").count();
      console.log(`match report lists ${reportGoals} goals (live showed ${goals})`);
      if (reportGoals !== goals) fail("the match report and the live screen list different goals");
      reported = true;
    }
    await page.goto(`${base}/dashboard`);
    await idle(page);
  }
  if (!reported) fail("no match with a goal in 12 tries");

  // 3. Delete the save from the Save tab.
  await page.goto(`${base}/save`);
  const saveName = (await page.locator("h1").first().innerText()).trim();
  await page.getByRole("button", { name: "Delete this save" }).click();
  await page.screenshot({ path: `${out}/04-delete-confirm.png` });
  await page.getByRole("button", { name: "Yes, delete it" }).click();
  await page.waitForURL(`${base}/`, { timeout: 30_000 });
  await page.waitForTimeout(800);
  const listed = await page.getByText("Arsenal").count();
  console.log(`after delete: on ${page.url().replace(base, "") || "/"}, Arsenal saves listed: ${listed}`);
  await page.reload();
  await page.waitForTimeout(1500);
  const afterReload = await page.getByText("Arsenal").count();
  await page.goto(`${base}/dashboard`);
  await page.waitForTimeout(1500);
  console.log(`after reload: Arsenal saves listed: ${afterReload}; /dashboard sends you to ${page.url().replace(base, "") || "/"}`);
  if (listed || afterReload) fail(`the save "${saveName}" is still listed`);
  await page.screenshot({ path: `${out}/05-after-delete.png` });

  console.log(errors.length ? `PROBLEMS:\n  ${errors.join("\n  ")}` : "all checks passed, no page errors");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

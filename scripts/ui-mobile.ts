/**
 * Phase 14: every screen on a phone. Starts a save on a 390 x 844 touch screen, plays to
 * the first match day, watches part of a live match, and visits every page. For each it
 * saves a screenshot (first screen only, like a phone shows) and reports anything wider
 * than the screen, which on a phone means sideways scrolling.
 *
 *   npx tsx scripts/ui-mobile.ts [baseUrl] [outDir]
 */
import { chromium, type Page } from "playwright-core";

const [base = "http://localhost:4173", out = "test-results/ui-mobile"] = process.argv.slice(2);

/** Elements sticking out past the right edge of the screen (outside scrollable boxes). */
async function overflow(page: Page): Promise<string[]> {
  // Sent as source text: tsx would otherwise add a helper the page doesn't have.
  return page.evaluate(`(() => {
    const width = document.documentElement.clientWidth;
    const scrollable = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const s = getComputedStyle(e);
        if ((s.overflowX === "auto" || s.overflowX === "scroll" || s.overflowX === "hidden") && e.scrollWidth > e.clientWidth - 1) return true;
      }
      return false;
    };
    const out = [];
    if (document.documentElement.scrollWidth > width + 1) out.push("page is " + document.documentElement.scrollWidth + "px wide");
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.right <= width + 1) continue;
      if (scrollable(el.parentElement)) continue;
      const cls = typeof el.className === "string" && el.className ? "." + el.className.split(" ").slice(0, 3).join(".") : "";
      out.push(el.tagName.toLowerCase() + cls + " reaches " + Math.round(r.right) + "px: " + JSON.stringify((el.textContent || "").trim().slice(0, 40)));
      if (out.length > 6) break;
    }
    return out;
  })()`);
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors: string[] = [];
  const problems: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));

  const visit = async (name: string, path?: string) => {
    if (path) await page.goto(`${base}${path}`);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${out}/${name}.png` });
    const found = await overflow(page);
    console.log(`${name}: ${found.length ? "OVERFLOW\n    " + found.join("\n    ") : "ok"}`);
    if (found.length) problems.push(name);
  };

  await visit("01-title", "/");
  await page.getByRole("link", { name: "New game", exact: true }).click();
  await page.getByText("Pick your club").waitFor();
  await visit("02-new-game");
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Arsenal"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await visit("03-dashboard");

  // Play to the first match day and watch it live for a bit.
  // Continue stops early when something needs the manager (a transfer offer), so repeat.
  for (let i = 0; i < 6 && !(await page.getByRole("button", { name: "Watch match" }).isVisible()); i++) {
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll("header button")].some((b) => (b as HTMLButtonElement).disabled), null, { timeout: 120_000 });
    await page.waitForTimeout(500);
  }
  await page.getByRole("button", { name: "Watch match" }).waitFor({ timeout: 10_000 });
  await visit("04-match-day");
  await page.getByRole("button", { name: "Watch match" }).click();
  await page.waitForURL("**/live/**");
  await page.waitForTimeout(2500);
  await visit("05-live-match");
  // Skip to full time, then open the match report (this records the result).
  await page.getByRole("button", { name: "Skip to end" }).click();
  await page.getByRole("button", { name: "Match report" }).waitFor({ timeout: 30_000 });
  await visit("06-full-time");
  await page.getByRole("button", { name: "Match report" }).click();
  await page.waitForURL("**/match/**", { timeout: 60_000 });
  await visit("06b-match-report");

  const routes: [string, string][] = [
    ["07-squad", "/squad"], ["08-fixtures", "/fixtures"], ["09-table", "/table"], ["10-cups", "/competitions"],
    ["11-stats", "/leaders"], ["12-scout", "/scout"], ["13-transfers", "/transfers"], ["14-finances", "/finances"],
    ["15-news", "/news"], ["16-save", "/save"],
  ];
  for (const [name, path] of routes) await visit(name, path);
  await page.goto(`${base}/squad`);
  await page.locator('a[href^="/player/"]').first().click();
  await visit("18-player");
  await page.goto(`${base}/table`);
  await page.locator('a[href^="/club/"]').nth(3).click();
  await visit("19-club");

  console.log(problems.length ? `\nOVERFLOW ON: ${problems.join(", ")}` : "\nno overflow");
  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no page errors");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

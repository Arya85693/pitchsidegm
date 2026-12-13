/**
 * The youth academy in the browser: starts a Manchester United save, opens the Academy screen,
 * checks the rating, the real graduates and the prospects, promotes one prospect and releases
 * another, then checks Barcelona's club page shows its academy and graduates.
 *
 *   npx tsx scripts/ui-academy.ts [baseUrl] [outDir]
 */
import { chromium, type Page } from "playwright-core";

const [base = "http://localhost:4180", out = "test-results/ui-academy"] = process.argv.slice(2);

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
  page.on("dialog", (d) => d.accept());
  const checks: [string, boolean][] = [];
  const check = (name: string, ok: boolean) => {
    checks.push([name, ok]);
    console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  };

  await page.goto(`${base}/new`);
  await page.getByText("Pick your club").waitFor();
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Manchester United"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await idle(page);

  await page.getByRole("navigation").getByRole("link", { name: "Academy", exact: true }).click();
  await page.getByRole("heading", { name: /Prospects/ }).waitFor();
  const rows = () => page.locator("tbody tr").count();
  const before = await rows();
  const panel = await page.locator("section", { has: page.getByRole("heading", { name: "Academy", exact: true }) }).innerText();
  console.log(`prospects: ${before}; academy panel: ${panel.replace(/\n/g, " | ")}`);
  check("the academy has prospects", before >= 8);
  check("the rating is shown with a label", /\b\d{2}\b\s*\|?\s*(Elite|Excellent|Good|Average|Basic)/.test(panel));
  check("real graduates are listed", /Rashford|Mainoo|McTominay|Garner|Carreras/.test(panel));
  check("potential is shown as a range", (await page.locator("tbody tr td:nth-child(5)").allInnerTexts()).every((t) => /^\d+–\d+$/.test(t.trim())));
  await page.screenshot({ path: `${out}/01-academy.png`, fullPage: true });

  const first = (await page.locator("tbody tr td:nth-child(2) span.font-semibold").first().innerText()).trim();
  await page.locator("tbody tr").first().getByRole("button", { name: "Promote" }).click();
  await idle(page);
  const promoted = await page.getByText(/joins the first-team squad/).count();
  check(`promoting ${first} moves him to the first team`, promoted > 0 && (await rows()) === before - 1);
  await page.getByRole("navigation").getByRole("link", { name: "Squad", exact: true }).click();
  await page.waitForTimeout(600);
  check("he is in the squad list", (await page.getByText(first, { exact: false }).count()) > 0);

  await page.getByRole("navigation").getByRole("link", { name: "Academy", exact: true }).click();
  await page.getByRole("heading", { name: /Prospects/ }).waitFor();
  const n = await rows();
  await page.locator("tbody tr").last().getByRole("button", { name: "Release" }).click();
  await idle(page);
  check("releasing a prospect removes him", (await rows()) === n - 1 && (await page.getByText(/leaves the academy/).count()) > 0);
  await page.screenshot({ path: `${out}/02-after-actions.png`, fullPage: true });

  // Another club's page: Barcelona's academy and graduates.
  await page.goto(`${base}/club/c8634`);
  const barca = await page.locator("section", { has: page.getByRole("heading", { name: "Academy", exact: true }) }).innerText();
  check("Barcelona's club page shows an elite academy with Yamal", /Elite/.test(barca) && /Lamine Yamal/.test(barca));
  await page.screenshot({ path: `${out}/03-barcelona.png`, fullPage: true });

  check("no page errors", errors.length === 0);
  if (errors.length) console.log(errors.join("\n"));
  await browser.close();
  const failed = checks.filter(([, ok]) => !ok).length;
  console.log(failed ? `${failed} check(s) failed` : "all checks passed");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

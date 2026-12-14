/**
 * Transfer statuses and loans in the browser: starts a Manchester United save, plays a
 * week of the summer window so clubs review their squads, then checks the "Loan listed"
 * filter, asks to borrow a player, loan-lists one of your own, and looks for loans in
 * the done deals.
 *
 *   npx tsx scripts/ui-loans.ts [baseUrl] [outDir]
 */
import { chromium, type Page } from "playwright-core";
import { openTab } from "./lib/nav";

const [base = "http://localhost:4180", out = "test-results/ui-loans"] = process.argv.slice(2);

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

  // A week of the window: squad reviews put players on the transfer and loan lists.
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByText(/week/i).first().click();
  await idle(page);

  await openTab(page, "Transfers");
  // Transfers › Search players: pick a transfer status on its tile, then Search.
  await page.getByRole("button", { name: "Search players", exact: true }).first().click();
  const search = async (status: string) => {
    const back = page.getByRole("button", { name: "‹ Change search" });
    if (await back.isVisible()) await back.click();
    const label: Record<string, string> = { listed: "Transfer listed", loanListed: "Loan listed", wants: "Wants to leave", free: "Free agents", any: "" };
    const box = page.getByRole("textbox", { name: "Transfer status", exact: true });
    await box.fill(label[status]);
    await box.press("Enter");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.waitForTimeout(300);
    return page.locator("tbody tr").count();
  };
  const counts: Record<string, number> = {};
  for (const k of ["listed", "loanListed", "wants", "free", "any"]) counts[k] = await search(k);
  console.log(`search rows: ${JSON.stringify(counts)}`);
  check("loan-listed players appear", counts.loanListed > 0);
  check("transfer-listed players appear", counts.listed > 0);
  await search("loanListed");
  const tags = await page.locator("tbody tr").allInnerTexts();
  check("every row in the loan filter says Loan listed", tags.every((t) => /loan listed/i.test(t)));
  await page.screenshot({ path: `${out}/01-loan-listed.png`, fullPage: true });

  // Ask about a loan for the first few loan-listed players until one says yes.
  const links = await page.locator("tbody tr td:nth-child(2) a").evaluateAll((as) => as.map((a) => a.getAttribute("href")!).slice(0, 8));
  let borrowed = false;
  for (const href of links) {
    await page.goto(`${base}${href}`);
    await page.getByRole("heading", { name: /^(Loan|On loan)$/ }).first().waitFor();
    const ask = page.getByRole("button", { name: "Ask about a loan" });
    if (!(await ask.isVisible())) continue;
    await page.locator("section", { has: page.getByRole("heading", { name: "Loan", exact: true }) }).locator("select").selectOption("1");
    await ask.click();
    await idle(page);
    const reply = await page.locator("section", { has: page.getByRole("heading", { name: /^(Loan|On loan)$/ }) }).first().innerText();
    console.log(`${href}: ${reply.split("\n").pop()}`);
    if (/joins on loan/.test(reply) && /On loan from/.test(reply)) {
      borrowed = true;
      await page.screenshot({ path: `${out}/02-loan-agreed.png`, fullPage: true });
      break;
    }
  }
  check("a loan request can be agreed", borrowed);
  if (borrowed) {
    const panel = await page.locator("section", { has: page.getByRole("heading", { name: "On loan" }) }).count();
    const tag = await page.getByText("On loan", { exact: true }).count();
    check("the loanee's page shows he is on loan", panel > 0 && tag > 0);
  }

  // Loan-list one of your own young players.
  await openTab(page, "Squad");
  await page.waitForTimeout(600);
  const own = await page.locator('tbody a[href^="/player/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  await page.goto(`${base}${own[own.length - 1]}`);
  await page.getByRole("button", { name: "Loan list" }).click();
  await idle(page);
  check("loan-listing your own player shows the tag", (await page.getByText("Loan listed", { exact: true }).count()) > 0);
  check("the button turns into Take off loan list", await page.getByRole("button", { name: "Take off loan list" }).isVisible());
  await page.screenshot({ path: `${out}/03-own-loan-listed.png`, fullPage: true });

  await openTab(page, "Squad");
  await page.waitForTimeout(600);
  check("squad page shows status tags", (await page.getByText(/Loan listed|On loan/).count()) > 0);
  await page.screenshot({ path: `${out}/04-squad.png`, fullPage: true });

  await openTab(page, "Transfers");
  await page.getByRole("button", { name: /Offers/ }).click();
  await page.waitForTimeout(400);
  if (borrowed) check("the loans panel lists your loanee", (await page.getByText("On loan with you").count()) > 0);
  await page.screenshot({ path: `${out}/05-inbox.png`, fullPage: true });

  await page.getByRole("button", { name: "Done deals" }).click();
  await page.getByRole("button", { name: "All leagues", exact: true }).click();
  await page.waitForTimeout(400);
  const loanRows = await page.locator("tbody tr td:last-child", { hasText: "Loan" }).count();
  console.log(`loans among the latest done deals: ${loanRows}`);
  check("done deals show loans", loanRows > 0);
  await page.screenshot({ path: `${out}/06-deals.png`, fullPage: true });

  console.log(errors.length ? `errors:\n  ${errors.join("\n  ")}` : "no page errors");
  const failed = checks.filter(([, ok]) => !ok).length;
  console.log(failed ? `${failed} check(s) failed` : "all checks passed");
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

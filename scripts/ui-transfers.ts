/**
 * UI check for Phase 9: start a save, bid for a player on his Buy screen, look at Transfers.
 *
 *   npx tsx scripts/ui-transfers.ts [baseUrl] [outDir] [targetPlayerId]
 *
 * Without a player id it tries mid-level players at clubs outside England until one is open to talks.
 */
import { chromium } from "playwright-core";
import { openTab } from "./lib/nav";
import { skipTour } from "./lib/nav";

const [base = "http://localhost:4173", out = "test-results/ui-transfers", given = ""] = process.argv.slice(2);

/** Players worth trying: rated 70 to 78, aged 23 to 30, at clubs in other countries' top flights. */
async function candidates(): Promise<string[]> {
  const res = await fetch(`${base}/data/world.json`);
  const w = await res.json();
  const top = new Set(w.leagues.filter((l: { tier: number; country: string }) => l.tier === 1 && l.country !== "ENG").map((l: { id: string }) => l.id));
  const clubs = new Map((Array.isArray(w.clubs) ? w.clubs : Object.values(w.clubs)).map((c: { id: string; leagueId: string }) => [c.id, c]));
  const year = 2026;
  return (Array.isArray(w.players) ? w.players : Object.values(w.players))
    .filter((p: { clubId?: string; birthDate: string; potential: number }) => {
      const c = p.clubId ? clubs.get(p.clubId) as { leagueId: string } | undefined : undefined;
      const age = year - Number(p.birthDate.slice(0, 4));
      return c && top.has(c.leagueId) && age >= 23 && age <= 30 && p.potential >= 70 && p.potential <= 78;
    })
    .slice(0, 40)
    .map((p: { id: string }) => p.id);
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()} ${m.location().url}`));
  const shot = async (name: string) => {
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    console.log("screenshot", name);
  };

  await page.goto(`${base}/new`);
  await page.getByText("Pick your club").waitFor();
  for (let i = 0; i < 30 && (await page.locator(".picker-card").getAttribute("data-club")) !== "Arsenal"; i++) await page.getByRole("button", { name: "Next club" }).click();
  await page.getByRole("button", { name: "Take charge" }).click();
  await page.waitForURL("**/dashboard", { timeout: 60_000 });
  await skipTour(page);

  // Bid for a player at another club, on his Buy screen: the one given, or the first open to talks.
  const talk = page.getByRole("button", { name: /Open talks|Talk to his agent/ });
  let target = "";
  for (const id of given ? [given] : await candidates()) {
    await page.goto(`${base}/transfers/buy/${id}`);
    if (await talk.waitFor({ timeout: given ? 30_000 : 4_000 }).then(() => true, () => false)) { target = id; break; }
  }
  if (!target) throw new Error("No player open to talks");
  console.log("target", target);
  await talk.click();
  await page.getByRole("button", { name: /Submit offer|Offer contract/ }).waitFor();
  await shot("01-player-offer-form");
  await page.getByRole("button", { name: /Submit offer|Offer contract/ }).click();
  await page.waitForTimeout(1200);
  await shot("02-after-bid");

  await openTab(page, "Transfers");
  await shot("03-transfers-available");
  await page.getByRole("tab", { name: /Negotiations/ }).click();
  await shot("04-transfers-offers");

  // Search by position in two steps, group then exact spot: right-backs, his main-position players
  // first, then those who also play there; fit first.
  await page.evaluate(() => sessionStorage.removeItem("pitchside.search"));
  await openTab(page, "Transfers");
  await page.getByRole("tab", { name: "Search players" }).click();
  if (!(await page.getByRole("textbox", { name: "Exact position" }).isDisabled())) errors.push("check: the exact position is open before a group is picked");
  await page.getByRole("button", { name: "Next position group" }).click();
  await page.getByRole("button", { name: "Next position group" }).click();
  if ((await page.getByRole("textbox", { name: "Position group" }).inputValue()) !== "Defenders") errors.push("check: the second group is not Defenders");
  await page.getByRole("textbox", { name: "Exact position" }).fill("Right-back");
  await page.getByRole("textbox", { name: "Exact position" }).press("Enter");
  const spot = await page.getByRole("textbox", { name: "Exact position" }).inputValue();
  console.log(`exact position picked: ${spot}`);
  if (!/Right-back/.test(spot)) errors.push(`check: exact position shows "${spot}", not right back`);
  await shot("04a-search-two-level-position");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByText(/found · sort by/).waitFor({ timeout: 15_000 });
  await shot("04b-search-right-backs");
  // Main right-backs fill the first pages; page on until those who also play there begin.
  for (let i = 0; i < 25 && !(await page.getByText(/Also plays here/).count()); i++) await page.getByRole("button", { name: /^Show \d+ more$/ }).click();
  const also = await page.getByText(/Also plays here/).count();
  console.log(`right-back search: ${also} shown who also play there`);
  if (!also) errors.push("check: the position search shows nobody who also plays there");
  await page.getByText(/Also plays here/).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/04c-search-also-plays.png` });

  // Scout: the same two steps (group, then exact position); those who also play there come after.
  await openTab(page, "Scout");
  await page.getByRole("combobox", { name: /^Position/ }).selectOption("MID");
  await page.getByRole("combobox", { name: /^Exact position/ }).selectOption("DM");
  await page.locator("[data-scout-result]").first().waitFor();
  for (let i = 0; i < 12 && !(await page.getByText(/Also plays here/).count()); i++) await page.getByRole("button", { name: /^Show \d+ more$/ }).click();
  const scoutAlso = await page.getByText(/Also plays here/).count();
  console.log(`scout DM search: ${scoutAlso} shown who also play there`);
  if (!scoutAlso) errors.push("check: the scout's position search shows nobody who also plays there");
  await page.getByRole("button", { name: "Main position only" }).click();
  if (await page.getByText(/Also plays here/).count()) errors.push("check: Main position only still shows players who also play there");

  // Own player: contract panel.
  await openTab(page, "Squad");
  await page.getByRole("tab", { name: "Squad list" }).click();
  await page.locator('a[href^="/player/"]').first().click();
  await shot("05-own-player-contract");

  // Renewing him has its own screen, laid out like buying: the strip, the talks as a chat, the reply box.
  await page.getByRole("link", { name: /Renew his contract|Continue contract talks/ }).click();
  await page.waitForURL("**/transfers/renew/**");
  await page.locator(".deal-reply").waitFor();
  const openRenewal = page.getByRole("button", { name: "Negotiate a new contract" });
  if (await openRenewal.count()) await openRenewal.click();
  if (!(await page.getByRole("button", { name: "Offer contract" }).waitFor({ timeout: 8000 }).then(() => true, () => false))) {
    await shot("05b-renewal-failed");
    console.log("renewal reply box:", (await page.locator(".deal-reply").innerText()).replace(/\s+/g, " "));
  }
  await page.getByRole("button", { name: "Offer contract" }).click();
  await page.locator(".deal-bubble.is-you").first().waitFor({ timeout: 15_000 });
  const lines = await page.locator(".deal-bubble").count();
  console.log(`renewal talks: ${lines} lines in the conversation`);
  if (!(await page.getByRole("region", { name: "The deal at a glance" }).count())) errors.push("check: the renewal screen has no top strip");
  await shot("05b-renewal-talks");

  // A week of market activity.
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByText(/week/i).first().click();
  await page.waitForTimeout(3000);
  await openTab(page, "Transfers");
  await page.getByRole("tab", { name: "Done deals" }).click();
  await shot("06-done-deals");

  // A bid for one of your players (if one came in that week) opens like your own talks.
  await page.getByRole("tab", { name: /Negotiations/ }).click();
  // Bids for your players come when they come: a few more weeks if none yet.
  for (let i = 0; i < 4 && !(await page.getByText("Bids for your players", { exact: true }).isVisible()); i++) {
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByText(/week/i).first().click();
    await page.waitForTimeout(3000);
    await openTab(page, "Transfers");
    await page.getByRole("tab", { name: /Negotiations/ }).click();
  }
  if (await page.getByText("Bids for your players", { exact: true }).isVisible()) {
    await page.getByRole("button", { name: /Your answer/ }).first().click();
    const ask = await page.getByRole("button", { name: "Ask for this fee" }).isVisible();
    console.log(`bid for your player: sale talks ${ask ? "shown" : "missing"}`);
    if (!ask) errors.push("check: a bid for your player has no sale talks");
    await shot("07-sale-talks");
  } else console.log("no bid for your players this week");

  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no page errors");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

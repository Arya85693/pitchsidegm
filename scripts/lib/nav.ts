/**
 * For the browser scripts: open a page from the game's navigation, its section first (the top
 * row) and then the page in the row below (GameShell.tsx SECTIONS).
 */
import type { Page } from "playwright-core";

const SECTION: Record<string, string> = {
  Home: "Home", Board: "Home", Inbox: "Home", News: "Home",
  Squad: "Squad", Training: "Squad", Academy: "Squad", Injuries: "Squad", Contracts: "Squad",
  Fixtures: "Season", Calendar: "Season", Table: "Season", Cups: "Season", Stats: "Season",
  Transfers: "Transfers", Scout: "Transfers",
  Finances: "Club", Managers: "Club", Jobs: "Club", International: "Club",
  Save: "Save",
};

/** Press Continue until match day. It stops early whenever something needs the manager (a transfer offer). */
export async function toMatchday(page: Page): Promise<void> {
  for (let i = 0; i < 30 && !(await page.getByRole("button", { name: "Watch match" }).isVisible()); i++) {
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll("header button")].some((b) => (b as HTMLButtonElement).disabled), null, { timeout: 120_000 });
    await page.waitForTimeout(300);
  }
  await page.getByRole("button", { name: "Watch match" }).waitFor({ timeout: 10_000 });
}

export async function openTab(page: Page, label: string): Promise<void> {
  const section = SECTION[label];
  if (!section) throw new Error(`No tab called ${label}`);
  await page.getByRole("navigation", { name: "Sections", exact: true }).getByRole("link", { name: section, exact: true }).click();
  // A section opens on its first page, which has the section's name (Home, Squad, Transfers, Save).
  if (label !== section) await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: label, exact: true }).click();
  // Wait until the page has really changed, so a script doesn't click something on the old one.
  if (section !== "Save") await page.getByRole("navigation", { name: "Pages" }).locator('a[aria-current="page"]', { hasText: label }).first().waitFor({ timeout: 30_000 });
}

/** A new save opens with the guided tour over the page: skip it (the tutorial script walks through it). */
export async function skipTour(page: Page): Promise<void> {
  const tour = page.getByRole("dialog", { name: "Guided tour" });
  await tour.waitFor({ timeout: 5_000 }).catch(() => {});
  if (await tour.isVisible()) await tour.getByRole("button", { name: "Skip the tour" }).click();
}

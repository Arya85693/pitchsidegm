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

export async function openTab(page: Page, label: string): Promise<void> {
  const section = SECTION[label];
  if (!section) throw new Error(`No tab called ${label}`);
  await page.getByRole("navigation", { name: "Sections", exact: true }).getByRole("link", { name: section, exact: true }).click();
  // A section opens on its first page, which has the section's name (Home, Squad, Transfers, Save).
  if (label !== section) await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: label, exact: true }).click();
  // Wait until the page has really changed, so a script doesn't click something on the old one.
  if (section !== "Save") await page.getByRole("navigation", { name: "Pages" }).locator('a[aria-current="page"]', { hasText: label }).first().waitFor({ timeout: 30_000 });
}

/**
 * For the browser scripts: open a page from the game's navigation, its section first (the top
 * row) and then the page in the row below (GameShell.tsx SECTIONS).
 */
import type { Page } from "playwright-core";

const SECTION: Record<string, string> = {
  Home: "Home", Inbox: "Home", News: "Home",
  Squad: "Squad", Academy: "Squad",
  Fixtures: "Season", Calendar: "Season", Table: "Season", Cups: "Season", Stats: "Season",
  Transfers: "Transfers", Scout: "Transfers",
  Finances: "Club", Managers: "Club", Jobs: "Club", International: "Club",
  Save: "Save",
};

export async function openTab(page: Page, label: string): Promise<void> {
  const section = SECTION[label];
  if (!section) throw new Error(`No tab called ${label}`);
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: section, exact: true }).click();
  // A section opens on its first page, which has the section's name (Home, Squad, Transfers, Save).
  if (label !== section) await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: label, exact: true }).click();
}

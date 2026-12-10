/**
 * UI check for a save that is already seasons in: imports a .pitchside file (see
 * make-test-save.ts) and screenshots the screens that show careers and history.
 *
 *   npx tsx scripts/ui-career.ts <save.pitchside> [baseUrl] [outDir] [playerId...]
 */
import { chromium } from "playwright-core";

const [file, base = "http://localhost:4173", out = "test-results/ui-career", ...playerIds] = process.argv.slice(2);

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

  await page.goto(base);
  await page.locator('input[type="file"]').setInputFiles(file);
  await page.getByText(/Imported/).waitFor();
  await page.locator(".card", { hasText: "2028/2029" }).getByRole("button", { name: "Play" }).first().click();
  await page.waitForURL("**/dashboard");
  await shot("01-dashboard");
  await page.getByRole("link", { name: "News", exact: true }).click();
  await shot("02-news");
  await page.getByRole("link", { name: "Squad", exact: true }).click();
  await shot("03-squad");
  await page.locator('a[href^="/player/"]').first().click();
  await shot("04-player");
  await page.getByRole("link", { name: "Finances", exact: true }).click();
  await shot("06-finances");
  for (const id of playerIds) {
    await page.goto(`${base}/player/${id}`);
    await shot(`05-player-${id}`);
  }
  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no page errors");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

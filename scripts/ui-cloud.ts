/**
 * Phase 13 "Done when": a save started on one device continues on another.
 *
 * Two separate browser profiles play the two devices: a laptop and a phone (with a phone
 * screen size). Each has its own IndexedDB, exactly like two real devices. They share a
 * stand-in cloud that this script answers itself (the httpBackend REST shape), so the
 * check runs without a real Supabase project.
 *
 *   npx tsx scripts/ui-cloud.ts [baseUrl] [outDir]
 */
import { chromium, type Page } from "playwright-core";
import { openTab } from "./lib/nav";
import { skipTour } from "./lib/nav";

const [base = "http://localhost:4173", out = "test-results/ui-cloud"] = process.argv.slice(2);
const CLOUD = `${base}/__testcloud`;
const store = new Map<string, { row: unknown; file: Buffer }>();

async function device(browser: import("playwright-core").Browser, name: string, viewport: { width: number; height: number }, mobile: boolean) {
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  await context.addInitScript((url) => localStorage.setItem("pitchsidegm:testCloud", url), CLOUD);
  // The stand-in cloud: one shared store for both devices.
  await context.route(`${CLOUD}/**`, async (route) => {
    const req = route.request();
    const id = decodeURIComponent(new URL(req.url()).pathname.split("/").pop() ?? "");
    if (req.method() === "GET" && id === "saves") {
      return route.fulfill({ json: [...store.values()].map((x) => x.row) });
    }
    if (req.method() === "PUT") {
      store.set(id, { row: JSON.parse(decodeURIComponent(req.headers()["x-row"])), file: req.postDataBuffer() ?? Buffer.alloc(0) });
      return route.fulfill({ status: 204 });
    }
    if (req.method() === "GET") {
      const hit = store.get(id);
      return hit ? route.fulfill({ body: hit.file, contentType: "application/gzip" }) : route.fulfill({ status: 404 });
    }
    if (req.method() === "DELETE") {
      store.delete(id);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 405 });
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${name} pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`${name} console: ${m.text()}`));
  return { page, errors };
}

const shot = async (page: Page, file: string) => {
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/${file}.png`, fullPage: true });
  console.log("screenshot", file);
};

/** The in-game date in the top bar, e.g. "Sat, 15 Aug 2026". */
const gameDate = async (page: Page) => (await page.locator('header a[href^="/club/"] .num').first().innerText()).split("·")[1].trim();

async function advance(page: Page, times: number) {
  for (let i = 0; i < times; i++) {
    const quick = page.getByRole("button", { name: "Quick sim" });
    if (await quick.isVisible()) await quick.click();
    else await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll("header button")].some((b) => (b as HTMLButtonElement).disabled), null, { timeout: 120_000 });
    await page.waitForTimeout(300);
  }
}

async function signIn(page: Page) {
  await page.goto(base);
  await page.getByRole("heading", { name: "Cloud saves" }).waitFor();
  await page.getByLabel("Email address").fill("player@example.com");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.getByText("Signed in as").waitFor();
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const laptop = await device(browser, "laptop", { width: 1440, height: 1000 }, false);
  const phone = await device(browser, "phone", { width: 390, height: 844 }, true);
  const fail = (msg: string) => {
    throw new Error(msg);
  };

  // Laptop: sign in, start a save, play a few match days, upload it.
  await signIn(laptop.page);
  await shot(laptop.page, "01-laptop-title");
  await laptop.page.getByRole("link", { name: "New game", exact: true }).click();
  await laptop.page.getByText("Pick your club").waitFor();
  for (let i = 0; i < 30 && (await laptop.page.locator(".picker-card").getAttribute("data-club")) !== "Arsenal"; i++) await laptop.page.getByRole("button", { name: "Next club" }).click();
  await laptop.page.getByRole("button", { name: "Take charge" }).click();
  await laptop.page.waitForURL("**/dashboard", { timeout: 60_000 });
  await skipTour(laptop.page);
  await advance(laptop.page, 4);
  const laptopDate = await gameDate(laptop.page);
  await openTab(laptop.page, "Save");
  await laptop.page.getByRole("button", { name: "Upload to cloud" }).click();
  await laptop.page.getByText("Uploaded.").waitFor();
  await shot(laptop.page, "02-laptop-uploaded");
  console.log("laptop uploaded at", laptopDate);

  // Phone: sign in, download the save, carry on from the same day.
  await signIn(phone.page);
  const card = phone.page.locator("[data-cloud-save]").first();
  await card.getByText("Not on this device").waitFor();
  await shot(phone.page, "03-phone-cloud-list");
  await card.getByRole("button", { name: "Download" }).click();
  await phone.page.getByText("is now on this device").waitFor();
  await phone.page.getByRole("button", { name: "Play" }).first().click();
  await phone.page.waitForURL("**/dashboard");
  const phoneDate = await gameDate(phone.page);
  console.log("phone continues at", phoneDate);
  if (phoneDate !== laptopDate) fail(`phone opened the save at ${phoneDate}, laptop left it at ${laptopDate}`);
  await shot(phone.page, "04-phone-dashboard");

  // Phone plays on with automatic upload switched on, then the tab is hidden.
  await openTab(phone.page, "Save");
  await phone.page.getByLabel("Keep the cloud copy up to date automatically").check();
  await advance(phone.page, 3);
  const phoneLater = await gameDate(phone.page);
  await phone.page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await phone.page.waitForTimeout(3000);
  console.log("phone played on to", phoneLater);

  // Laptop: the cloud copy is now ahead; bring it back and carry on.
  await laptop.page.goto(base);
  const lcard = laptop.page.locator("[data-cloud-save]").first();
  await lcard.getByText("Cloud copy is further ahead").waitFor({ timeout: 15_000 });
  await shot(laptop.page, "05-laptop-cloud-ahead");
  await lcard.getByRole("button", { name: "Download" }).click();
  await laptop.page.getByText("is now on this device").waitFor();
  await laptop.page.getByRole("button", { name: "Play" }).first().click();
  await laptop.page.waitForURL("**/dashboard");
  const back = await gameDate(laptop.page);
  console.log("laptop continues at", back);
  if (back !== phoneLater) fail(`laptop opened the save at ${back}, phone left it at ${phoneLater}`);

  const errors = [...laptop.errors, ...phone.errors];
  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no page errors");
  console.log("PASS: the save continued across devices");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

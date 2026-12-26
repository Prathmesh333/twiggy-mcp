import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const origin =
  process.argv[2] || "https://twiggy-genie-mcp.shortlistd.workers.dev";
import { register } from "./test-account.mjs";
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const width of [1360, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 850 } });
    page.on("pageerror", (e) => console.error(e.message));
    page.on("response", (r) => {
      if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
    });
    page.setDefaultTimeout(13000);
    const btn = (name) => page.getByRole("button", { name, exact: true });
    await register(page, origin);
    await page.locator("article").first().waitFor();
    await page.waitForFunction(() =>
      Array.from(document.images).every(
        (i) => i.complete && i.naturalWidth > 0,
      ),
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    if (process.env.SHOP_SCREEN)
      await page.screenshot({ path: process.env.SHOP_SCREEN + width + ".png" });
    await page.getByRole("textbox").fill("Mysore Masala Dosa");
    await page.locator(".card").filter({ hasText: "Sweet Corner 85" }).click();
    await page
      .locator(".line")
      .filter({ hasText: "Mysore Masala Dosa (Regular)" })
      .filter({ hasText: "₹272" })
      .getByRole("button", { name: "Add", exact: true })
      .click();
    await page.getByText(/View cart/).click();
    await page.getByText(/Review order/).click();
    await page.getByText(/Place order/).click();
    await page.locator(".receipt").filter({ hasText: "Twiggy web" }).waitFor();
    assert.match(await page.locator(".receipt").innerText(), /272/);
    page.on("dialog", (d) => d.accept());
    await btn("Cancel order").click();
    await page.getByText("Cancelled", { exact: true }).waitFor();
    await page.reload();
    await btn("Orders").click();
    await page.getByText("Cancelled", { exact: true }).waitFor();
    await page.close();
    console.log(
      width,
      "layout, search, menu, checkout, cancel and reload passed",
    );
  }
} finally {
  await browser.close();
}

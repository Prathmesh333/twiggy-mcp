import { randomBytes } from "node:crypto";
export async function register(page, origin) {
  const username = "test_" + randomBytes(10).toString("hex"),
    password = randomBytes(24).toString("hex");
  await page.goto(origin + "/signup");
  await page.fill("[name=username]", username);
  await page.fill("[name=password]", password);
  await page.fill("[name=address]", "City centre");
  await page.check("[value=peanut]");
  await page.click("button[type=submit],form button");
  await page.waitForURL(origin + "/", { timeout: 18000 });
  return { username, password };
}

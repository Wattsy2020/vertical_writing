import { test, expect } from "@playwright/test";

for (const [width, height] of [
  [1350, 920],
  [390, 844],
]) {
  test("Convert and copy at " + width + "px", async ({ page, context }) => {
    await page.setViewportSize({ width, height });
    await context.grantPermissions(["clipboard-write", "clipboard-read"]);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    const text = page.getByLabel("Japanese text");
    const column = page.getByLabel("Column height");
    const submit = page.getByRole("button", { name: "Convert" });
    const output = page.locator("#result");
    await expect(page.getByText("How to use")).toHaveCount(0);
    await expect(page.locator("footer")).toBeVisible();
    await expect(page.locator("footer")).toHaveText(
      "Text is sent for conversion only. It isn’t saved.",
    );
    await expect(column).toHaveValue("8");
    await expect(page.locator("#copy")).toBeDisabled();
    if (process.env.CAPTURE)
      await page.screenshot({ path: "target/home-" + width + ".png", fullPage: true });
    await page.getByText("Try an example").click();
    await expect(text).not.toBeEmpty();
    await submit.click();
    await expect(output).toBeVisible();
    if (process.env.CAPTURE)
      await page.screenshot({ path: "target/result-" + width + ".png", fullPage: true });
    await text.fill("犬\n東京都");
    await column.selectOption("2");
    await expect(output).toBeHidden();
    await submit.click();
    await expect(output).toHaveJSProperty("textContent", "東 犬 \n京 　 \n都 　 \n");
    await page.locator("#copy").click();
    await expect(page.locator("#copy")).toHaveText("Copied!");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      await output.textContent(),
    );
    await text.fill("東京\n\n大阪");
    await submit.click();
    await expect(output).toHaveJSProperty("textContent", "大 　 東 \n阪 　 京 \n");
    await text.fill("猫".repeat(150));
    await submit.click();
    await expect(output).toBeVisible();
    expect(await output.evaluate((el) => el.scrollLeft > 0)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
  });
}

test("Handle errors, literal markup and denied clipboard access", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  await page.goto("/");
  const text = page.locator("#text");
  const submit = page.locator("#convert");
  await text.fill("𠮷".repeat(2001));
  await expect(submit).toBeDisabled();
  await expect(page.locator("#count")).toHaveText("2,001");
  await text.fill("猫");
  for (const status of [413, 429, 503]) {
    await page.route("**/api/convert", (route) => route.fulfill({ status }), { times: 1 });
    await submit.click();
    await expect(page.locator("#feedback")).not.toBeEmpty();
    await expect(text).toHaveValue("猫");
  }
  const literal = "<b>猫</b>";
  await page.route("**/api/convert", (route) =>
    route.fulfill({ body: literal, contentType: "text/plain" }),
  );
  await submit.click();
  await expect(page.locator("#result")).toHaveText(literal);
  await page.locator("#copy").click();
  await expect(page.locator("#copy-status")).toContainText("selected");
  expect(await page.evaluate(() => window.getSelection().toString())).toBe(literal);
});

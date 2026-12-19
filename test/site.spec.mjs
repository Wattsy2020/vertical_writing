import { test, expect } from "@playwright/test";

test.use({ locale: "en-US" });

test.describe("Link previews", () => {
  test.use({ javaScriptEnabled: false });

  test("Serve a high-resolution PNG and a font-independent seal", async ({ page, request }) => {
    await page.goto("/");
    const icon = await request.get(await page.locator('link[rel="icon"]').getAttribute("href"));
    expect(icon.ok()).toBe(true);
    expect(await icon.text()).not.toContain("<text");

    const meta = (key) => page.locator(`meta[property="og:${key}"]`).getAttribute("content");
    const image = new URL(await meta("image"));
    expect(image.protocol).toBe("https:");
    expect(image.origin).toBe(new URL(await meta("url")).origin);
    expect(await meta("image:width")).toBe("1200");
    expect(await meta("image:height")).toBe("1200");

    // Fetch the advertised path from the local build, without contacting production.
    const response = await page.goto(image.pathname);
    expect(response.headers()["content-type"]).toBe("image/png");
    await expect(page.locator("img")).toHaveJSProperty("naturalWidth", 1200);
    await expect(page.locator("img")).toHaveJSProperty("naturalHeight", 1200);
  });
});

test("scheduled warmup and requests use the same resident dictionary", async ({ request }) => {
  const warm = () => request.get("/cdn-cgi/local/scheduled", { params: { cron: "* * * * *" } });
  const convert = () => request.post("/api/convert", { data: { text: "犬\n東京都", height: 2 } });
  const event = await warm();
  expect(await event.text()).toBe("ok");
  // Wait longer than a hibernatable object's normal 10-second idle window.
  await new Promise((resolve) => setTimeout(resolve, 12_000));
  const [first, second, renewal] = await Promise.all([convert(), convert(), warm()]);
  expect(await renewal.text()).toBe("ok");
  for (const result of [first, second]) {
    expect(result.status()).toBe(200);
    expect(result.headers()["server-timing"]).toContain('desc="warm"');
    expect(await result.text()).toBe("東 犬 \n京 　 \n都 　 \n");
  }
  expect((await request.get("/api/dictionary/0.bin")).status()).toBe(404);
});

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
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("button", { name: "日本語" })).toBeVisible();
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
  await page.getByRole("button", { name: "日本語" }).click();
  await expect(page.locator("#copy-status")).toContainText("文章を選択しました");
});

test.describe("Japanese browser", () => {
  test.use({ locale: "ja-JP" });

  for (const width of [1350, 390]) {
    test("Switch languages after conversion at " + width + "px", async ({ page, context }) => {
      await page.setViewportSize({ width, height: 844 });
      await context.grantPermissions(["clipboard-write", "clipboard-read"]);
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("lang", "ja");
      expect(await page.evaluate(() => localStorage.getItem("tategaki.language"))).toBeNull();
      await expect(page).toHaveTitle(/日本語の縦書き変換/);
      await expect(page.locator("h1")).toHaveText("日本語を縦書きに。");
      await expect(page.locator("footer")).toHaveText("入力した文章は変換にのみ使用し、保存しません。");
      const text = page.getByLabel("日本語の文章");
      const column = page.getByLabel("1列の文字数");
      const english = page.getByRole("button", { name: "English" });
      await expect(english).toHaveAttribute("lang", "en");
      await expect(text).toHaveAttribute("placeholder", "ここに日本語を入力…");
      await expect(page.locator("#empty")).toContainText("ここに変換結果が表示されます");
      if (process.env.CAPTURE)
        await page.screenshot({ path: "target/ja-home-" + width + ".png", fullPage: true });
      await page.getByRole("button", { name: "例文を試す" }).click();
      const input = await text.inputValue();
      await column.selectOption("10");
      await page.getByRole("button", { name: "変換" }).click();
      const result = page.getByLabel("変換結果");
      await expect(result).toBeVisible();
      const output = await result.textContent();
      if (process.env.CAPTURE)
        await page.screenshot({ path: "target/ja-result-" + width + ".png", fullPage: true });
      await page.getByRole("button", { name: "コピー" }).click();
      await expect(page.locator("#copy")).toHaveText("コピーしました");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(output);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await english.click();
      await expect(page.getByLabel("Japanese text")).toHaveValue(input);
      await expect(page.getByLabel("Column height")).toHaveValue("10");
      await expect(page.getByLabel("Converted text")).toHaveJSProperty("textContent", output);
      await expect(page.locator("#copy")).toHaveText("Copied!");
      await page.reload();
      await expect(page.getByRole("button", { name: "日本語" })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.locator("#text")).toHaveValue("");
    });
  }
});

test("Use the first supported language and switch even with storage blocked", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "languages", { configurable: true, value: ["fr-FR"] });
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("blocked");
      },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "日本語" })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "languages", { value: ["fr-FR", "ja", "en-GB"] });
    window.dispatchEvent(new Event("languagechange"));
  });
  await page.getByRole("button", { name: "English" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("languagechange")));
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("Translate validation, pending requests and errors in place", async ({ page }) => {
  await page.goto("/");
  const submit = page.locator("#convert");
  const feedback = page.locator("#feedback");
  const language = page.locator("#language");
  await language.click();
  await page.reload();
  await expect(submit).toHaveText("変換");
  await submit.click();
  await expect(feedback).toHaveText("変換する文章を入力してください。");
  await page.locator("#text").fill("𠮷".repeat(2001));
  await expect(feedback).toContainText("あと1文字");
  await language.click();
  await expect(submit).toBeDisabled();
  await expect(feedback).toContainText("Remove 1 character ");
  const request = Promise.withResolvers();
  await page.route("**/api/convert", (route) => request.resolve(route));
  await page.locator("#text").fill("猫");
  await submit.click();
  await expect(submit).toHaveText("Converting…");
  await language.click();
  await expect(submit).toHaveText("変換中…");
  await expect(feedback).toContainText("変換の準備");
  await (await request.promise).fulfill({ status: 429 });
  await expect(feedback).toContainText("1分ほど");
  await language.click();
  await expect(feedback).toContainText("Too many requests");
  await expect(submit).toBeEnabled();
});

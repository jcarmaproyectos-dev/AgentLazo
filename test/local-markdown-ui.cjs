// Standalone synthetic renderer; no authenticated browser, no network, mocked clipboard.
const assert = require("node:assert/strict"),
  path = require("node:path"),
  fs = require("node:fs");
const esbuild = require("esbuild"),
  { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
(async () => {
  const result = await esbuild.build({
    absWorkingDir: root,
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import{LocalMarkdown}from'./local-markdown';const root=createRoot(document.querySelector('#root'));window.renderMarkdown=text=>root.render(<LocalMarkdown text={text}/>);`,
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    jsx: "automatic",
    outfile: "fixture.js",
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await chromium.launch({
    executablePath:
      process.env.AB_CHROME || undefined,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 990, height: 700 },
    });
    page.setDefaultTimeout(4500);
    let requests = [];
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error("pageerror", e.message);
    });
    await page.route(/^https?:/, (r) => {
      requests.push(r.request().url());
      return r.abort();
    });
    await page.setContent(
      '<div class="shell" style="display:block;width:380px"><div class="lp"><div id="root"></div></div></div>',
    );
    for (const name of ["ui.css", "local-panel.css"])
      await page.addStyleTag({
        content: fs
          .readFileSync(path.join(root, name), "utf8")
          .replace(/^@(?:import|source)[^;]+;/gm, ""),
      });
    for (const out of result.outputFiles.filter((x) => x.path.endsWith(".css")))
      await page.addStyleTag({ content: out.text });
    await page.evaluate(() => {
      window.copies = [];
      window.rejectCopy = false;
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            if (window.rejectCopy) throw Error("denied");
            window.copies.push(text);
          },
        },
      });
    });
    await page.addScriptTag({
      content: result.outputFiles.find((x) => x.path.endsWith(".js")).text,
    });
    await page.waitForFunction(
      () => typeof window.renderMarkdown === "function",
    );
    const input = [
      "## Encabezado",
      "**negrita** y *cursiva* y `inline`",
      "",
      "| Columna A | Columna B |",
      "| --- | --- |",
      "| a | " + "x".repeat(1200) + " |",
      "",
      "- Uno",
      "- Dos",
      "",
      "1. Tres",
      "2. Cuatro",
      "",
      "> Cita",
      "",
      "---",
      "",
      '<img src="https://evil.invalid/x" onerror="window.pwned=1"><script>window.pwned=1</script>',
      "[clic](javascript:window.pwned=1) ![imagen](https://evil.invalid/x)",
      "",
      "```python",
      "print(42)",
      "```",
      "",
      "```python extra-info",
      "print(99)",
      "```",
      "",
      "~~~sql",
      "SELECT 1;",
    ];
    await page.evaluate(
      (lines) => window.renderMarkdown(lines.join("\n")),
      input,
    );
    await page.getByRole("heading", { name: "Encabezado" }).waitFor();
    assert.equal(await page.locator(".lp-md table").count(), 1);
    assert.equal(await page.locator(".lp-md strong").count(), 1);
    assert.equal(await page.locator(".lp-md em").count(), 1);
    assert.equal(await page.locator(".lp-md ul li").count(), 2);
    assert.equal(await page.locator(".lp-md ol li").count(), 2);
    assert.equal(await page.locator(".lp-md blockquote").count(), 1);
    assert.equal(await page.locator(".lp-md hr").count(), 1);
    assert.equal(
      await page
        .locator(
          ".lp-md img,.lp-md script,.lp-md iframe,.lp-md a,.lp-md [href],.lp-md [src]",
        )
        .count(),
      0,
    );
    assert.equal(await page.evaluate(() => window.pwned), undefined);
    assert.ok((await page.locator(".lp-md").textContent()).includes("<img"));
    assert.ok(
      (await page.locator(".lp-md").textContent()).includes("print(99)"),
    );
    assert.equal(
      await page.evaluate(
        () =>
          document.querySelector(".shell").scrollWidth >
          document.querySelector(".shell").clientWidth,
      ),
      false,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    const buttons = page.getByRole("button", { name: "Copiar", exact: true });
    assert.equal(await buttons.count(), 3);
    await buttons.first().click();
    await page.getByRole("button", { name: "Copiado", exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.copies), ["print(42)"]);
    await page.evaluate(() => (window.rejectCopy = true));
    await page
      .getByRole("button", { name: "Copiar", exact: true })
      .last()
      .click();
    await page.getByText("No se pudo copiar", { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.copies), ["print(42)"]);
    await page.evaluate(() => {
      window.rejectCopy = false;
      window.renderMarkdown("~~~sql\nSELECT 2;");
    });
    await page.locator(".lp-code pre").getByText("SELECT 2;").waitFor();
    await page.getByRole("button", { name: "Copiar", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.copies), [
      "print(42)",
      "SELECT 2;",
    ]);
    assert.equal(
      await page.evaluate(
        () =>
          document.querySelector(".shell").scrollWidth >
          document.querySelector(".shell").clientWidth,
      ),
      false,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    // Indented, unsupported fence used to stall the parser without consuming a line.
    await page.evaluate(() =>
      window.renderMarkdown("    ```ignored\ncontinúa"),
    );
    await page.getByText("continúa", { exact: false }).waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log(
      "PASS synthetic Markdown render, malformed/open fences, HTML/links inert, clipboard success/failure, width and no network.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

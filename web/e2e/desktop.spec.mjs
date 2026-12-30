import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const PREVIEW_PORT = 4179;
const SHOTS_DIR = process.env.SAVE_SCREENSHOTS_DIR
  ? path.resolve(process.env.SAVE_SCREENSHOTS_DIR)
  : null;

async function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    "/home/nova/code/vr-agent/web/node_modules/playwright/index.mjs",
  ].filter(Boolean);

  try {
    const req = createRequire(import.meta.url);
    return req("playwright");
  } catch {
    // Try explicit fallback locations
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return await import(pathToFileURL(candidate).href);
    }
  }
  throw new Error(
    "Playwright not found. Install playwright or set PLAYWRIGHT_MODULE.",
  );
}

function resolveChromiumPath() {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_PATH;
  }
  const cached =
    "/home/nova/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome";
  return fs.existsSync(cached) ? cached : undefined;
}

async function waitForServer(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function startPreviewServer() {
  const viteBin = path.join(WEB_DIR, "node_modules", ".bin", "vite");
  const child = spawn(
    viteBin,
    ["preview", "--host", "127.0.0.1", "--port", String(PREVIEW_PORT), "--strictPort"],
    {
      cwd: WEB_DIR,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stderr.on("data", (buf) => {
    const msg = buf.toString();
    if (msg.toLowerCase().includes("error")) {
      process.stderr.write(msg);
    }
  });
  return child;
}

async function shot(page, name) {
  if (!SHOTS_DIR) return;
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`) });
}

async function getScrollerMetrics(page, selector = ".soft-scroll.flex-1.overflow-y-auto") {
  return page.evaluate((sel) => {
    const nodes = Array.from(document.querySelectorAll(sel));
    return nodes.map((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop,
      dist: Math.max(0, Math.round(el.scrollHeight - el.clientHeight - el.scrollTop)),
    }));
  }, selector);
}

async function main() {
  const { chromium } = await loadPlaywright();
  const executablePath = resolveChromiumPath();
  const externalBaseUrl = process.env.BASE_URL;
  const baseUrl = externalBaseUrl ?? `http://127.0.0.1:${PREVIEW_PORT}`;
  const server = externalBaseUrl ? null : startPreviewServer();

  let browser;
  const consoleErrors = [];
  const pageErrors = [];

  try {
    await waitForServer(baseUrl);

    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });

    // Inject mock Web Speech API so voice input can be verified deterministically
    await context.addInitScript(() => {
      class MockSpeechRecognition {
        static lastInstance = null;
        lang = "zh-CN";
        continuous = false;
        interimResults = false;
        onresult = null;
        onerror = null;
        onend = null;
        constructor() {
          MockSpeechRecognition.lastInstance = this;
          window.__mockRecognition = this;
        }
        start() {
          this.__started = true;
        }
        stop() {
          this.__stopped = true;
          this.onend?.();
        }
        abort() {
          this.__aborted = true;
        }
      }
      window.SpeechRecognition = MockSpeechRecognition;
    });

    const page = await context.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });

    console.log("1. Demo main view: stick-to-bottom, lazy Shiki/KaTeX, voice & attachments");
    await page.goto(`${baseUrl}/?demo=1`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-slot='app-topbar']");
    await page.waitForSelector("textarea");
    await page.waitForTimeout(600);

    // Check main view composer has attachment & voice buttons
    assert.equal(await page.locator("button[aria-label='添加附件']").count(), 1);
    assert.equal(await page.locator("[data-slot='composer-voice-btn']").count(), 1);

    // Check main scroller lands at bottom
    const mainMetrics = await getScrollerMetrics(page);
    assert.ok(mainMetrics.length >= 1, "Expected main conversation scroller");
    assert.ok(mainMetrics[0].dist <= 2, `Expected main dist <= 2, got ${mainMetrics[0].dist}`);

    // Upward wheel disengages stick-to-bottom
    const box = await page.locator(".soft-scroll.flex-1.overflow-y-auto").first().boundingBox();
    if (box && mainMetrics[0].scrollHeight > mainMetrics[0].clientHeight + 40) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, -320);
      await page.waitForTimeout(250);
      const afterWheel = await getScrollerMetrics(page);
      assert.ok(afterWheel[0].dist > 20, "Expected upward wheel to scroll away from bottom");
    }

    console.log("2. Desktop voice input (interim preview + final transcript append)");
    await page.locator("[data-slot='composer-voice-btn']").first().click();
    await page.waitForSelector("[data-slot='voice-status-bar']");
    await page.evaluate(() => {
      window.__mockRecognition?.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: { isFinal: false, length: 1, 0: { transcript: "帮我检查一下", confidence: 0.9 } },
        },
      });
    });
    const interimText = await page.locator("[data-slot='voice-status-bar']").innerText();
    assert.ok(interimText.includes("帮我检查一下"), `Unexpected interim text: ${interimText}`);
    await shot(page, "01-voice-recording");

    await page.evaluate(() => {
      window.__mockRecognition?.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: { isFinal: true, length: 1, 0: { transcript: "帮我检查一下构建", confidence: 0.98 } },
        },
      });
    });
    const draftAfterVoice = await page.locator("textarea").first().inputValue();
    assert.ok(draftAfterVoice.includes("帮我检查一下构建"), `Expected transcript in draft, got: ${draftAfterVoice}`);
    await page.locator("[data-slot='composer-voice-btn']").first().click();
    await page.locator("[data-slot='voice-status-bar']").waitFor({ state: "detached" });

    console.log("3. Split workspace: stick-to-bottom + attachment & voice parity");
    const wsRows = page.locator("[data-slot='sidebar-workspace-row']");
    assert.ok((await wsRows.count()) > 0, "Expected at least one demo workspace");
    await wsRows.first().click();
    await page.waitForSelector("[data-slot='workspace-pane']");
    await page.waitForTimeout(800);

    const paneCount = await page
      .locator("[data-slot='workspace-pane']:not([data-pane-kind='document'])")
      .count();
    assert.ok(paneCount >= 2, `Expected >= 2 chat panes, got ${paneCount}`);

    const paneAttachCount = await page.locator("[data-slot='workspace-pane'] button[aria-label='添加附件']").count();
    const paneVoiceCount = await page.locator("[data-slot='workspace-pane'] [data-slot='composer-voice-btn']").count();
    assert.equal(paneAttachCount, paneCount, "Every split chat pane must have an attachment button");
    assert.equal(paneVoiceCount, paneCount, "Every split chat pane must have a voice button");

    const paneMetrics = await page.evaluate(() => {
      return Array.from(
        document.querySelectorAll("[data-slot='workspace-pane']:not([data-pane-kind='document']) .soft-scroll.flex-1.overflow-y-auto"),
      ).map((el) => ({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollTop: el.scrollTop,
        dist: Math.max(0, Math.round(el.scrollHeight - el.clientHeight - el.scrollTop)),
      }));
    });
    for (const [i, m] of paneMetrics.entries()) {
      assert.ok(m.dist <= 2, `Split pane ${i} expected dist <= 2, got ${m.dist}`);
    }
    await shot(page, "02-split-workspace");

    console.log("4. Send message with code & math -> lazy Shiki + lazy KaTeX");
    await page.locator("[data-slot='sidebar'] button").filter({ hasText: "Palo" }).first().click().catch(async () => {
      await page.locator("button[aria-label='Palo']").click();
    });
    await page.waitForTimeout(400);
    const mainInput = page.locator("textarea").first();
    await mainInput.fill("用一段简短的 TypeScript 代码和公式 $E = mc^2$ 回复我");
    await mainInput.press("Enter");
    await page.waitForTimeout(1500);
    await page.waitForSelector(".katex", { timeout: 10_000 });
    await shot(page, "03-chat-katex");

    console.log("5. Inspector Files tab -> lazy CodeMirror mount & Backlog tab");
    await page.locator("button[aria-label='文件']").click();
    const filePattern = /\.(ts|tsx|js|json|css|md)/i;
    const jsonFileRow = page.locator("button").filter({ hasText: /\.json/i }).first();
    const anyCodeRow = page.locator("button").filter({ hasText: filePattern }).first();
    await anyCodeRow.waitFor({ state: "visible", timeout: 10_000 });
    const targetRow = (await jsonFileRow.count()) > 0 ? jsonFileRow : anyCodeRow;
    await targetRow.click();
    const toggleCode = page.locator("button[aria-label='编辑模式'], button[aria-label='源码模式']");
    if ((await toggleCode.count()) > 0) {
      await toggleCode.first().click();
    }
    await page.waitForSelector("[data-slot='codemirror-editor']", { timeout: 10_000 });
    await page.waitForTimeout(300);
    await shot(page, "04-inspector-codemirror");
    await page.locator("button[aria-label='待办']").click();
    await page.waitForTimeout(300);

    console.log("6. Settings i18n (zh -> en -> zh), dark mode, shortcuts dialog");
    await page.locator("button[aria-label='设置']").click();
    await page.waitForSelector("[data-slot='settings-dialog']");
    await page.locator("[data-slot='settings-lang-en']").click();
    await page.waitForTimeout(200);
    assert.ok(
      (await page.locator("[data-slot='settings-dialog']").innerText()).includes("Settings"),
      "Expected English label after switching language to en",
    );
    await page.locator("[data-slot='settings-dialog']").getByRole("radio", { name: "Dark" }).click();
    await page.waitForTimeout(250);
    await shot(page, "05-settings-en-dark");
    await page.locator("[data-slot='settings-lang-zh']").click();
    await page.locator("[data-slot='settings-dialog']").getByRole("radio", { name: "浅色" }).click();
    await page.keyboard.press("Escape");
    await page.locator("[data-slot='settings-dialog']").waitFor({ state: "detached" });

    // Shortcuts dialog via Ctrl+/ (deterministic on Linux Playwright)
    await page.locator("[data-slot='app-topbar']").click({ position: { x: 10, y: 10 } });
    await page.keyboard.press("Control+/");
    await page.waitForSelector("[data-slot='shortcuts-dialog']");
    await page.keyboard.press("Escape");
    await page.locator("[data-slot='shortcuts-dialog']").waitFor({ state: "detached" });

    console.log("7. PairingDialog dual tabs (no horizontal overflow)");
    await page.locator("[data-slot='host-switcher-trigger']").click();
    await page.getByRole("menuitem", { name: /连接真实主机|配对/ }).click();
    await page.waitForSelector("[data-slot='pairing-dialog']");
    assert.equal(await page.locator("[data-slot='pairing-tab-direct']").count(), 1);
    assert.equal(await page.locator("[data-slot='pairing-tab-relay']").count(), 1);
    const overflowDirect = await page.locator("[data-slot='pairing-dialog']").evaluate(
      (el) => el.scrollWidth > el.clientWidth + 2,
    );
    assert.equal(overflowDirect, false, "PairingDialog direct tab should not overflow horizontally");
    await page.locator("[data-slot='pairing-tab-relay']").click();
    await page.waitForTimeout(150);
    const overflowRelay = await page.locator("[data-slot='pairing-dialog']").evaluate(
      (el) => el.scrollWidth > el.clientWidth + 2,
    );
    assert.equal(overflowRelay, false, "PairingDialog relay tab should not overflow horizontally");
    await page.keyboard.press("Escape");

    assert.deepEqual(pageErrors, [], `Page errors occurred: ${pageErrors.join("\n")}`);
    assert.deepEqual(consoleErrors, [], `Console errors occurred: ${consoleErrors.join("\n")}`);
    console.log("PASS: All 7 desktop E2E scenarios passed with zero console/page errors.");
  } finally {
    await browser?.close();
    if (server && !server.killed) {
      server.kill("SIGTERM");
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

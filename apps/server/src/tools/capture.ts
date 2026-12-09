import fs from "node:fs";
import type { Actor, MediaAsset, TimelineProject } from "@studio/schema";
import type { StudioStore } from "../db.js";
import type { RealtimeHub } from "../hub.js";
import { saveBufferAsProjectAsset } from "./asset-helpers.js";

export interface CaptureWebpageInput {
  projectId: string;
  url: string;
  viewportWidth?: number;
  viewportHeight?: number;
  deviceScaleFactor?: number;
  fullPage?: boolean;
  waitMs?: number;
  selectors?: string[];
  name?: string;
  actor?: Actor;
}

export interface CapturedElementBox {
  selector: string;
  found: boolean;
  text?: string;
  xPx?: number;
  yPx?: number;
  widthPx?: number;
  heightPx?: number;
  /** Ready to drop into spotlight-focus-callout targetX / targetY */
  xPercent?: number;
  yPercent?: number;
  widthPercent?: number;
  heightPercent?: number;
  centerXPercent?: number;
  centerYPercent?: number;
}

export interface CaptureWebpageResult {
  asset: MediaAsset;
  viewport: { width: number; height: number; deviceScaleFactor: number };
  pageTitle: string;
  elements: CapturedElementBox[];
  project: TimelineProject;
}

let cachedBrowserExecutable: string | null = null;

async function resolveChromiumExecutable(): Promise<string | undefined> {
  if (cachedBrowserExecutable && fs.existsSync(cachedBrowserExecutable)) {
    return cachedBrowserExecutable;
  }

  // 1. Reuse Remotion's already-installed headless Chrome / Chromium (zero extra Docker size!)
  try {
    const { ensureBrowser } = await import("@remotion/renderer");
    const ensured = await ensureBrowser();
    if (ensured && "path" in ensured && typeof ensured.path === "string" && fs.existsSync(ensured.path)) {
      cachedBrowserExecutable = ensured.path;
      return ensured.path;
    }
  } catch {
    // Fall through to system Chrome/Edge probe
  }

  // 2. Fallback to common system Chrome / Edge paths (Windows & Linux)
  const candidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      cachedBrowserExecutable = candidate;
      return candidate;
    }
  }

  return undefined;
}

export async function runCaptureWebpage(
  deps: { store: StudioStore; hub: RealtimeHub },
  input: CaptureWebpageInput,
): Promise<CaptureWebpageResult> {
  const project = deps.store.getProject(input.projectId);
  if (!project) throw new Error(`工程 "${input.projectId}" 不存在。`);

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input.url);
  } catch {
    throw new Error(`无效的网页地址: "${input.url}"`);
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("仅支持 http:// 或 https:// 协议的网页截图。");
  }

  const viewportWidth = Math.max(360, Math.min(2560, Math.round(input.viewportWidth ?? 1440)));
  const viewportHeight = Math.max(360, Math.min(2560, Math.round(input.viewportHeight ?? 900)));
  const deviceScaleFactor = Math.max(1, Math.min(3, input.deviceScaleFactor ?? 2));
  const fullPage = Boolean(input.fullPage);
  const waitMs = Math.max(0, Math.min(10_000, Math.round(input.waitMs ?? 800)));

  const { chromium } = await import("playwright-core");
  const executablePath = await resolveChromiumExecutable();

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--font-render-hinting=none",
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: viewportWidth, height: viewportHeight },
      deviceScaleFactor,
      locale: "zh-CN",
    });
    const page = await context.newPage();

    await page.goto(parsedUrl.toString(), {
      waitUntil: "networkidle",
      timeout: 30_000,
    }).catch(async () => {
      // Some pages keep long-polling connections; fallback to load event cleanly
      await page.waitForLoadState("load", { timeout: 10_000 }).catch(() => undefined);
    });

    if (waitMs > 0) {
      await page.waitForTimeout(waitMs);
    }

    const pageTitle = (await page.title().catch(() => "")) || parsedUrl.hostname;
    const docMetrics = await page.evaluate(() => ({
      width: Math.max(document.documentElement.scrollWidth, window.innerWidth),
      height: Math.max(document.documentElement.scrollHeight, window.innerHeight),
    }));

    const refWidth = fullPage ? docMetrics.width : viewportWidth;
    const refHeight = fullPage ? docMetrics.height : viewportHeight;

    const elements: CapturedElementBox[] = [];
    for (const selector of input.selectors ?? []) {
      const trimmed = selector.trim();
      if (!trimmed) continue;
      try {
        const loc = page.locator(trimmed).first();
        const box = await loc.boundingBox({ timeout: 2500 });
        if (!box) {
          elements.push({ selector: trimmed, found: false });
          continue;
        }
        const text = (await loc.innerText({ timeout: 1500 }).catch(() => ""))
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 80);
        const xPercent = Number(((box.x / refWidth) * 100).toFixed(2));
        const yPercent = Number(((box.y / refHeight) * 100).toFixed(2));
        const widthPercent = Number(((box.width / refWidth) * 100).toFixed(2));
        const heightPercent = Number(((box.height / refHeight) * 100).toFixed(2));
        elements.push({
          selector: trimmed,
          found: true,
          text,
          xPx: Math.round(box.x),
          yPx: Math.round(box.y),
          widthPx: Math.round(box.width),
          heightPx: Math.round(box.height),
          xPercent,
          yPercent,
          widthPercent,
          heightPercent,
          centerXPercent: Number((xPercent + widthPercent / 2).toFixed(2)),
          centerYPercent: Number((yPercent + heightPercent / 2).toFixed(2)),
        });
      } catch {
        elements.push({ selector: trimmed, found: false });
      }
    }

    const pngBuffer = await page.screenshot({
      type: "png",
      fullPage,
    });

    const hostSlug = parsedUrl.hostname.replace(/[^a-zA-Z0-9.-]/g, "_");
    const displayName =
      input.name?.trim() ||
      `网页截图-${hostSlug}${fullPage ? "-长图" : ""}-${deviceScaleFactor}x.png`;
    const filename = `capture_${hostSlug}_${Date.now().toString(36)}.png`;

    const saved = await saveBufferAsProjectAsset({
      store: deps.store,
      hub: deps.hub,
      projectId: input.projectId,
      buffer: Buffer.from(pngBuffer),
      filename,
      displayName,
      mimeType: "image/png",
      kind: "image",
      width: Math.round(refWidth * deviceScaleFactor),
      height: Math.round(refHeight * deviceScaleFactor),
      actor: input.actor ?? "agent",
      toolName: "capture_webpage",
    });

    return {
      asset: saved.asset,
      viewport: { width: viewportWidth, height: viewportHeight, deviceScaleFactor },
      pageTitle,
      elements,
      project: saved.project,
    };
  } finally {
    await browser.close();
  }
}

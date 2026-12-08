import { chromium, type Browser } from "playwright";

export interface Shots {
  desktop: Buffer;
  mobile: Buffer;
}

export async function withBrowser<T>(fn: (b: Browser) => Promise<T>): Promise<T> {
  // CHROME_PATH pozwala użyć zainstalowanego Chrome zamiast pobieranego przez Playwright
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  try {
    return await fn(browser);
  } finally {
    await browser.close();
  }
}

export async function screenshot(browser: Browser, html: string): Promise<Shots> {
  async function shot(width: number, height: number, isMobile: boolean): Promise<Buffer> {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: isMobile ? 2 : 1, isMobile });
    const page = await ctx.newPage();
    try {
      await page.setContent(html, { waitUntil: "load", timeout: 30_000 });
      await page.waitForTimeout(1500); // Tailwind CDN i fonty
      // Zrzut górnej części strony (pierwsze wrażenie) — pełna strona bywa bardzo długa
      return await page.screenshot({ fullPage: false, type: "png" });
    } finally {
      await ctx.close();
    }
  }
  return { desktop: await shot(1440, 900, false), mobile: await shot(390, 844, true) };
}

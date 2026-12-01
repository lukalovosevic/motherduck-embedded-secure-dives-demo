// Renders docs/architecture.svg -> docs/architecture.png (needs `playwright`)
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 1760, height: 1170 }, deviceScaleFactor: 2 });
await page.goto('file://' + path.join(dir, 'architecture.svg'));
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(dir, 'architecture.png') });
await browser.close();

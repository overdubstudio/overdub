// Screenshots of the singing sheet mock (docs/research/SINGING-SHEET.md), in muted headless Chromium on its own server
// (tools/pw.js):   node design/mock/singing-sheet/shoot.js
// They land in tools/.out/: singing-sheet-desktop.png (1440 x 900) and singing-sheet-phone.png (390 x 844), plus the
// phone's whole page (singing-sheet-phone-full.png). The mock makes no sound and asks for no mic.
import path from 'node:path';
import { open, OUTDIR } from '../../../tools/pw.js';

const SHOTS = [['singing-sheet-desktop', 1440, 900, false], ['singing-sheet-phone', 390, 844, false], ['singing-sheet-phone-full', 390, 844, true]];
let bad = 0;
for (const [name, width, height, fullPage] of SHOTS) {
  const { page, close, errors } = await open('/design/mock/singing-sheet/', { width, height });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) { bad++; console.log(`${name}: the page scrolls sideways by ${over} px`); }
  await page.screenshot({ path: path.join(OUTDIR, name + '.png'), fullPage });
  if (errors.length) { bad++; console.log(errors.join('\n')); }
  await close();
  console.log('shot', name);
}
process.exit(bad ? 1 : 0);

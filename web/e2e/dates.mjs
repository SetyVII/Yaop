// Date pills in a real browser, on a phone (Pixel 7) and a desktop viewport.
//
//   pnpm dev --port 5180 &
//   node e2e/dates.mjs [url]
//
// 1. `@ahora` and `@mañana` picked with Enter show the short label (`HH:MM`, `DD/MM`) while the
//    run keeps the full ISO value (spec/text.md, date run).
// 2. Keys typed fast right after picking a date land after it (none is lost while the pick saves).
// Screenshots land in /tmp.

import { chromium, devices } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:5180/';
const shots = '/tmp';
let failed = 0;

function check(condition, message) {
  console.log(`${condition ? '✓' : '✗'} ${message}`);
  if (!condition) failed += 1;
}

const pad = (n) => String(n).padStart(2, '0');

async function newVault(page) {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Crear bóveda nueva' }).click();
  await page.locator('#vault-name').fill('Fechas E2E');
  await page.locator('#vault-username').fill('fechas_e2e');
  await page.locator('#vault-password').fill('clave-fechas-123');
  await page.locator('#vault-password-confirm').fill('clave-fechas-123');
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await page.waitForSelector('.phrase-word');
  const words = (await page.locator('.phrase-text').allInnerTexts()).join(' ').split(' ');
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await page.waitForSelector('.confirm-grid input');
  const fields = page.locator('.confirm-grid .field');
  for (let slot = 0; slot < (await fields.count()); slot++) {
    const row = fields.nth(slot);
    const position = Number((await row.locator('label').innerText()).replace(/\D+/g, '')) - 1;
    await row.locator('input').fill(words[position] ?? '');
  }
  await page.getByRole('button', { name: 'He guardado mi frase' }).click();
  await page.getByRole('button', { name: 'Seguir sin servidor' }).click();
  await page.waitForSelector('.editor-page');
  // On a phone the sidebar (with "Nuevo") starts off-canvas.
  const expand = page.getByRole('button', { name: 'Expandir barra lateral' });
  if (await expand.isVisible()) await expand.click();
  await page.getByRole('button', { name: /^Nuevo$/ }).first().click();
  await page.waitForTimeout(300);
  if (await expand.count() === 0 && page.viewportSize().width < 800) {
    await page.locator('aside.sidebar').getByRole('button', { name: 'Contraer barra lateral' }).click();
    await page.waitForTimeout(300);
  }
  await page.locator('.editor-title').click();
  await page.keyboard.type('Fechas');
  await page.locator('.block [contenteditable="true"]').first().click();
}

/** Types `@query`, waits for the menu and picks the first row with Enter. */
async function pickDate(page, query) {
  await page.keyboard.type(`@${query}`);
  await page.waitForSelector('.menu-item');
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
}

const block = (page) => page.locator('.block [contenteditable="true"]').first();

async function run(name, contextOptions) {
  const browser = await chromium.launch();
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  await newVault(page);

  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const ddmm = `${pad(tomorrow.getDate())}/${pad(tomorrow.getMonth() + 1)}`;
  const tomorrowIso = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;

  // 1. Short labels, typed at a normal pace.
  await pickDate(page, 'ahora');
  await page.waitForTimeout(500);
  await page.keyboard.type(' ');
  await pickDate(page, 'mañana');
  await page.waitForTimeout(500);
  await page.keyboard.type(' ');
  await page.waitForTimeout(700);
  const labels = await block(page).locator('.run-date').evaluateAll((els) => els.map((el) => el.getAttribute('data-label')));
  const full = await block(page).locator('.run-date').evaluateAll((els) => els.map((el) => el.getAttribute('data-date')));
  check(labels[0] === hhmm || labels[0] === `${pad(now.getHours())}:${pad(now.getMinutes() + 1)}`,
    `${name}: @ahora shows HH:MM (${labels[0]})`);
  check(labels[1] === ddmm, `${name}: @mañana shows DD/MM (${labels[1]})`);
  check(full[1] === tomorrowIso, `${name}: the run keeps the ISO value (${full[1]})`);
  await page.screenshot({ path: `${shots}/yaop-dates-${name}.png` });

  // 2. Fast typing right after a pick (25 ms between keys).
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await page.keyboard.type('@mañana', { delay: 25 });
  await page.waitForSelector('.menu-item');
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
  await page.keyboard.type(' y luego', { delay: 25 });
  await page.waitForTimeout(800);
  const second = page.locator('.block [contenteditable="true"]').nth(1);
  const date = await second.locator('.run-date').getAttribute('data-date');
  const after = (await second.evaluate((el) => {
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.run-date').forEach((pill) => pill.remove());
    return clone.textContent;
  })).replace(/ /g, ' ');
  check(date === tomorrowIso && after === ' y luego', `${name}: fast keys after a picked date (${date} | ${JSON.stringify(after)})`);

  await browser.close();
}

// The app speaks Spanish here, so the day comes first (dmy).
await run('desktop', { viewport: { width: 1440, height: 900 }, locale: 'es-ES' });
await run('pixel7', { ...devices['Pixel 7'], locale: 'es-ES' });
console.log(failed ? `DATES FAILED (${failed})` : 'DATES OK');
process.exit(failed ? 1 : 0);

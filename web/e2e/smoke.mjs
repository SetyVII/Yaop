// End-to-end smoke test of the web client in a real browser.
//
//   pnpm dev --port 5180 &            (or pnpm preview --port 5180)
//   node e2e/smoke.mjs [url]
//
// It creates a vault through the UI, writes a note, reloads, unlocks with the phrase and checks
// that the content came back from the encrypted IndexedDB. Screenshots land in /tmp.

import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:5180/';
const shots = '/tmp';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));

function check(condition, message) {
  if (!condition) throw new Error(`E2E failed: ${message}`);
  console.log(`✓ ${message}`);
}

await page.goto(url, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'Crear bóveda nueva' }).click();
await page.locator('#vault-name').fill('Bóveda E2E');
await page.locator('#vault-username').fill('sety_e2e');
await page.locator('#vault-password').fill('clave-inicial-123');
await page.locator('#vault-password-confirm').fill('clave-inicial-123');
await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
await page.waitForSelector('.phrase-word');
const phrase = (await page.locator('.phrase-text').allInnerTexts()).join(' ');
check(phrase.split(' ').length === 24, 'onboarding shows 24 words');

// The phrase screen advances with "Siguiente"; the confirmation form ends with confirmOk.
await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
await page.waitForSelector('.confirm-grid input');
const fields = page.locator('.confirm-grid .field');
const words = phrase.split(' ');
for (let slot = 0; slot < (await fields.count()); slot++) {
  const row = fields.nth(slot);
  const label = await row.locator('label').innerText();
  const position = Number(label.replace(/\D+/g, '')) - 1;
  await row.locator('input').fill(words[position] ?? '');
}
await page.getByRole('button', { name: 'He guardado mi frase' }).click();
await page.getByRole('button', { name: 'Seguir sin servidor' }).click();
await page.waitForSelector('.editor-page');
check(true, 'vault opens into the editor');

// A brand-new note through the split "+ Nuevo" button, then title and a block.
await page.getByRole('button', { name: /^Nuevo$/ }).first().click();
await page.waitForTimeout(300);
await page.locator('.editor-title').click();
await page.keyboard.type('Nota end to end');
await page.locator('.block [contenteditable="true"]').first().click();
await page.keyboard.type('La clave nunca sale del navegador');
await page.waitForTimeout(700);
await page.screenshot({ path: `${shots}/yaop-light.png`, fullPage: false });
// Block editing: split, bold, undo / redo, merge back.
{
  const texts = async () => (await page.locator('.block [contenteditable="true"]').allInnerTexts()).map((x) => x.trim());
  await page.keyboard.press('Enter');
  await page.keyboard.type('segundo bloque');
  await page.waitForTimeout(700);
  let now = await texts();
  check(now.length === 2 && now[1] === 'segundo bloque', 'Enter splits into a second block ' + JSON.stringify(now));
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(500);
  const bold = await page.locator('.block [contenteditable="true"]').nth(1).locator('strong, b, .run-bold, [data-bold]').count();
  check(bold > 0, 'Ctrl+B bolds the selection');
  await page.keyboard.press('End');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  const afterUndo = await page.locator('.block [contenteditable="true"]').nth(1).locator('strong, b, .run-bold, [data-bold]').count();
  check(afterUndo === 0, 'Ctrl+Z undoes the bold');
  await page.keyboard.press('Control+Shift+z');
  await page.waitForTimeout(500);
  const afterRedo = await page.locator('.block [contenteditable="true"]').nth(1).locator('strong, b, .run-bold, [data-bold]').count();
  check(afterRedo > 0, 'Ctrl+Shift+Z redoes it');
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(500);
  now = await texts();
  check(now.length === 1 && now[0].endsWith('segundo bloque'), 'Backspace merges back ' + JSON.stringify(now));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  check((await texts()).length === 2, 'Ctrl+Z restores the split');
}


// Nothing readable may reach IndexedDB: ask the page for the raw rows.
const leaked = await page.evaluate(async () => {
  const dbs = (await indexedDB.databases()).map((db) => db.name).filter(Boolean);
  const findings = [];
  for (const name of dbs) {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    for (const store of db.objectStoreNames) {
      const rows = await new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const request = tx.objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const text = JSON.stringify(rows, (_, value) =>
        value instanceof Uint8Array ? Array.from(value.slice(0, 64)).join(',') : value,
      );
      if (/end to end|nunca sale|Nota end/i.test(text)) findings.push(`${name}/${store}`);
    }
    db.close();
  }
  return findings;
});
check(leaked.length === 0, 'IndexedDB holds no plaintext title or block text');

// localStorage may keep preferences only: no phrase, no vault key, no content.
const storage = await page.evaluate(() => ({ ...localStorage }));
const allowed = new Set(['yaop.theme', 'yaop.lang', 'yaop.autolock', 'yaop.hasVault', 'yaop.dayStartsAt']);
const extra = Object.keys(storage).filter((key) => !allowed.has(key));
check(extra.length === 0, `localStorage holds preferences only (${extra.join(', ') || 'none'})`);
check(!JSON.stringify(storage).includes(phrase.split(' ')[0] + ' ' + phrase.split(' ')[1]), 'no phrase in localStorage');

// Palette: Ctrl+K opens, Escape closes.
await page.keyboard.press('Control+k');
await page.waitForSelector('.palette');
await page.keyboard.press('Escape');
check((await page.locator('.palette').count()) === 0, '⌘K palette opens and closes');

// Dark mode, then reload and sign in with username + password.
await page.getByRole('button', { name: 'Cambiar tema' }).click();
await page.waitForTimeout(200);
await page.screenshot({ path: `${shots}/yaop-dark.png` });
await page.reload({ waitUntil: 'networkidle' });

// Wrong password is rejected.
await page.locator('#login-username').fill('sety_e2e');
await page.locator('#login-password').fill('wrong-password');
await page.getByRole('button', { name: 'Iniciar sesión' }).click();
await page.waitForFunction(() => (document.querySelector('#lock-error')?.textContent ?? '').trim() !== '');
check(true, 'wrong password is rejected');

// Correct password unlocks the vault.
await page.locator('#login-password').fill('clave-inicial-123');
await page.getByRole('button', { name: 'Iniciar sesión' }).click();
await page.waitForSelector('.editor-page');
check((await page.locator('.session-user').innerText()) === 'sety_e2e', 'top bar shows signed-in username');

// Sign out from the top bar, recover password using the 24-word phrase, and verify notes survive.
await page.getByRole('button', { name: 'Cerrar sesión' }).first().click();
await page.getByRole('button', { name: /Olvidaste tu contraseña/i }).click();
await page.locator('#recover-phrase').fill(phrase);
await page.locator('#recover-username').fill('sety_e2e');
await page.locator('#recover-password').fill('clave-nueva-456');
await page.locator('#recover-password-confirm').fill('clave-nueva-456');
await page.getByRole('button', { name: 'Guardar contraseña y entrar' }).click();
await page.waitForSelector('.editor-page');
check(true, 'password recovery with 24-word phrase unlocks vault');

await page.getByRole('button', { name: /^Nota\b/ }).first().click();
await page.waitForSelector('.card');
const cardText = await page.locator('.card').first().innerText();
check(cardText.includes('Nota end to end'), 'the note is listed after unlocking');
await page.locator('.card').first().click();
await page.waitForSelector('.editor-page');
await page.waitForFunction(() => {
  const root = document.querySelector('.block [data-text-root]');
  return root !== null && (root.textContent ?? '').includes('nunca sale del navegador');
});
const title = await page.locator('.editor-title').innerText();
const body = await page.locator('.block-list').innerText();
check(title.includes('Nota end to end'), 'title survives a reload and unlock');
check(body.includes('nunca sale del navegador'), 'block text survives a reload and unlock');
// A card click opens the quick view (peek); Escape closes it before walking the views.
if ((await page.locator('.peek-backdrop').count()) > 0) {
  await page.keyboard.press('Escape');
  await page.waitForSelector('.peek-backdrop', { state: 'detached' });
}

// Every view opens without an error, at 1440 and at 800 px.
for (const label of ['Calendario', 'Tareas', 'Hábitos', 'Por revisar', 'Consultas', 'Etiquetas', 'Grafo', 'Biblioteca', 'Hoy']) {
  await page.getByRole('button', { name: new RegExp(`^${label}`) }).first().click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${shots}/yaop-view-${label.replace(/\s+/g, '-')}.png` });
}
await page.screenshot({ path: `${shots}/yaop-library.png` });

// Typing faster than a save: keys pressed right after Enter (or a merge) land where the caret
// goes, in order, never in the block that is being split.
await page.getByRole('button', { name: /^Nuevo$/ }).first().click();
await page.waitForTimeout(300);
await page.locator('.block [contenteditable="true"]').first().click();
await page.keyboard.type('uno\ndos\n- tres\ncuatro');
await page.keyboard.press('Enter');
await page.keyboard.type('cinco');
await page.keyboard.press('Home');
await page.keyboard.press('Backspace');
await page.keyboard.type('!');
await page.waitForTimeout(1500);
const burst = await page.evaluate(() =>
  [...document.querySelectorAll('.block')].map((b) => `${b.dataset.type}:${b.querySelector('[data-text-root]')?.textContent ?? ''}`),
);
check(
  JSON.stringify(burst) === JSON.stringify(['paragraph:uno', 'paragraph:dos', 'bullet_list:tres', 'bullet_list:cuatro!cinco']),
  `a fast burst of Enter, markdown and merge lands in order (${burst.join(' | ')})`,
);

// Settings opens, its sections render and it closes with Escape.
await page.getByRole('button', { name: 'Ajustes' }).first().click();
await page.waitForSelector('.settings, .modal');
await page.waitForTimeout(400);
await page.screenshot({ path: `${shots}/yaop-settings.png` });
await page.keyboard.press('Escape');
check((await page.locator('.modal').count()) === 0, 'settings modal opens and closes');

// A real narrow window: a fresh page of the same vault at 800 px starts with the chrome closed.
const narrow = await context.newPage();
await narrow.setViewportSize({ width: 800, height: 900 });
await narrow.goto(url, { waitUntil: 'networkidle' });
if ((await narrow.locator('#login-password').count()) > 0) {
  await narrow.locator('#login-username').fill('sety_e2e');
  await narrow.locator('#login-password').fill('clave-nueva-456');
  await narrow.getByRole('button', { name: 'Iniciar sesión' }).click();
}
await narrow.waitForSelector('.editor-page');
const layout = await narrow.evaluate(() => {
  const pane = document.querySelector('.pane');
  return {
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    paneWidth: pane ? pane.getBoundingClientRect().width : 0,
    sidebar: getComputedStyle(document.querySelector('.sidebar')).transform,
  };
});
check(!layout.overflow, 'no horizontal overflow at 800 px');
check(layout.paneWidth > 500, `the canvas keeps ${Math.round(layout.paneWidth)} px at 800 px`);
check(layout.sidebar !== 'none', 'the sidebar is off-canvas at 800 px');
await narrow.screenshot({ path: `${shots}/yaop-800.png` });
await narrow.close();

check(errors.length === 0, `no console or page errors (${errors.slice(0, 3).join(' | ')})`);
await browser.close();
console.log('E2E OK');

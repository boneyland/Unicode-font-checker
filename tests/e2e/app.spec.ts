import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import * as hb from 'harfbuzzjs';
import { alternatesFont, remapped } from '../unit/make-font.ts';

const DEJAVU = readFileSync('.cache/dejavu/DejaVuSans.ttf');
const FONT = readFileSync('public/fonts/AtkinsonHyperlegibleNext.woff2');

/** Stands in for Google Fonts, so tests don't depend on the network. */
async function stubGoogle(page: Page) {
  await page.route('https://fonts.googleapis.com/**', (r) =>
    r.fulfill({ contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '@font-face{src:url(https://fonts.gstatic.com/x.woff2)}' }));
  await page.route('https://fonts.gstatic.com/**', (r) =>
    r.fulfill({ contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' }, body: FONT }));
}
const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await stubGoogle(page);
});
test.afterEach(() => expect(errors).toEqual([]));

const open = async (page: Page, text: string) => {
  await page.goto('./');
  await page.getByRole('textbox').first().fill(text);
};
const heading = (page: Page) => page.locator('#details h2');
const downloads = (page: Page) => page.getByRole('region', { name: 'Available to download' });

test('the top of the page links the repository and the commit it was built from', async ({ page }) => {
  await page.goto('./');
  const repo = 'https://github.com/boneyland/Unicode-font-checker';
  const links = page.getByRole('banner').getByRole('link');
  await expect(links.first()).toHaveAttribute('href', repo);
  await expect(links.first()).toHaveAccessibleName('GitHub repository');
  await expect(links.first().locator('svg')).toBeVisible();
  const sha = process.env.GITHUB_SHA;
  await expect(links).toHaveCount(sha ? 2 : 1);
  if (!sha) return;
  await expect(links.nth(1)).toHaveText(sha.slice(0, 7));
  await expect(links.nth(1)).toHaveAttribute('href', `${repo}/commit/${sha}`);
});
test('a pasted character', async ({ page }) => {
  await open(page, 'é');
  await expect(heading(page)).toHaveText('LATIN SMALL LETTER E WITH ACUTE');
  await expect(page.locator('#details')).toContainText('Latin-1 Supplement');
  await expect(page.locator('#details')).toContainText('C3 A9');
  await expect(downloads(page).getByRole('listitem').first()).toBeVisible();
  await expect(page).toHaveURL(/#00E9$/);
});
test('a code point', async ({ page }) => {
  await open(page, 'U+1F600');
  await expect(heading(page)).toHaveText('GRINNING FACE');
  await expect(page.locator('#details')).toContainText('Smileys & Emotion');
  await expect(downloads(page)).toContainText('Noto Color Emoji');
});
test('an emoji sequence shows the whole, then its parts', async ({ page }) => {
  await open(page, '👩🏽‍🚀');
  await expect(heading(page)).toHaveText('woman astronaut: medium skin tone');
  await expect(downloads(page).getByRole('listitem').filter({ hasText: 'Noto Color Emoji' })).toContainText('Draws it as one image');
  await expect(downloads(page).getByRole('listitem').filter({ hasText: 'GNU Unifont Upper' })).toContainText('Has the pieces only');
  await page.locator('#details').getByRole('link', { name: /ROCKET/ }).click();
  await expect(heading(page)).toHaveText('ROCKET');
  await page.goBack();
  await expect(heading(page)).toHaveText('woman astronaut: medium skin tone');
});
test('several characters', async ({ page }) => {
  await open(page, 'é中😀');
  await expect(page.locator('#row a')).toHaveCount(3);
  await expect(heading(page)).toHaveText('LATIN SMALL LETTER E WITH ACUTE');
  await page.locator('#row a').nth(1).click();
  await expect(heading(page)).toHaveText('CJK UNIFIED IDEOGRAPH-4E2D');
  await expect(page.locator('#row a')).toHaveCount(3);
  await expect(page.locator('#row a').nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#details')).toContainText('zhōng');
});
test('a code point among other characters', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('link', { name: 'a U+00AD a' }).click();
  await expect(page.getByRole('textbox').first()).toHaveValue('a U+00AD a');
  await expect(page.locator('#row a')).toHaveCount(3);
  await expect(heading(page)).toHaveText('LATIN SMALL LETTER A');
  await page.locator('#row a').nth(1).click();
  await expect(heading(page)).toHaveText('SOFT HYPHEN');
  await expect(page.getByRole('textbox').first()).toHaveValue('a U+00AD a');
  await expect(page.locator('#row a')).toHaveCount(3);
});
test('a repeated character can be chosen where it was clicked', async ({ page }) => {
  await open(page, 'éaé中é');
  const current = page.locator('#row a[aria-current]');
  const links = page.locator('#row a');
  for (const i of [2, 1, 4, 0]) {
    await links.nth(i).click();
    await expect(links.nth(i)).toHaveAttribute('aria-current', 'true');
    await expect(current).toHaveCount(1);
  }
  await expect(heading(page)).toHaveText('LATIN SMALL LETTER E WITH ACUTE');
});
test('choosing a character far down the row keeps its place', async ({ page }) => {
  await open(page, `${'中é'.repeat(99)}ab`);
  await page.locator('#row a').last().click();
  await expect(heading(page)).toHaveText('LATIN SMALL LETTER B');
  expect(await page.locator('#row .chars').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator('#row a').last()).toHaveAttribute('aria-current', 'true');
});
test('text of letters also shows its characters', async ({ page }) => {
  await open(page, 'abc');
  await page.locator('#row a').nth(2).click();
  await expect(heading(page)).toHaveText('LATIN SMALL LETTER C');
});
test('searching by name', async ({ page }) => {
  await open(page, 'snowman');
  await expect(page.locator('#results li').first()).toContainText('U+2603');
  await expect(page).toHaveURL(/#q=snowman$/);
  await page.getByRole('textbox').first().press('Enter');
  await expect(heading(page)).toHaveText('SNOWMAN');
  await expect(downloads(page)).toContainText('DejaVu Sans');
  await page.goBack();
  await expect(page.locator('#results li').first()).toContainText('U+2603');
  await expect(page.getByRole('textbox').first()).toHaveValue('snowman');
});
test('Enter pressed before results arrive opens the first one', async ({ page }) => {
  await page.route('**/search.txt', async (r) => { await new Promise((f) => setTimeout(f, 500)); await r.continue(); });
  await open(page, 'snowman');
  await page.getByRole('textbox').first().press('Enter');
  await expect(heading(page)).toHaveText('SNOWMAN');
});
/** Real key presses and pastes, which fill() doesn't imitate. */
const paste = async (page: Page, text: string) => {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+v');
};
test('Back returns to each paste', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('textbox').first().focus();
  await paste(page, 'é');
  await expect(heading(page)).toHaveText('LATIN SMALL LETTER E WITH ACUTE');
  await paste(page, '中');
  await expect(heading(page)).toHaveText('CJK UNIFIED IDEOGRAPH-4E2D');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('snow');
  await expect(page).toHaveURL(/#q=snow$/);
  await page.goBack();
  await expect(heading(page)).toHaveText('CJK UNIFIED IDEOGRAPH-4E2D');
  await page.goBack();
  await expect(heading(page)).toHaveText('LATIN SMALL LETTER E WITH ACUTE');
  await page.goBack();
  await expect(page.getByRole('textbox').first()).toHaveValue('');
});
test('an unchanged address adds nothing to the history', async ({ page }) => {
  await page.goto('./');
  const before = await page.evaluate(() => history.length);
  await page.getByRole('textbox').first().focus();
  await paste(page, 'é');
  await paste(page, 'é');
  await paste(page, 'U+00E9');
  await expect(heading(page)).toHaveText('LATIN SMALL LETTER E WITH ACUTE');
  expect(await page.evaluate(() => history.length)).toBe(before + 1);
});
test('a Korean syllable by name', async ({ page }) => {
  await open(page, 'hangul syllable ga');
  await expect(page.locator('#results li').first()).toContainText('U+AC00');
  await page.getByRole('textbox').first().press('Enter');
  await expect(heading(page)).toHaveText('HANGUL SYLLABLE GA');
});
test('no names match', async ({ page }) => {
  await open(page, 'zzzz');
  await expect(page.locator('#results')).toContainText('No characters named "zzzz".');
  await expect(page.locator('#row a')).toHaveCount(4);
});
test('digits offer a code point', async ({ page }) => {
  await open(page, '1234');
  await page.getByRole('link', { name: 'Did you mean U+1234?' }).click();
  await expect(heading(page)).toHaveText('ETHIOPIC SYLLABLE SEE');
});
test('a shared link', async ({ page }) => {
  await page.goto('./#1F600');
  await expect(heading(page)).toHaveText('GRINNING FACE');
  await page.goto('./#zzz');
  await expect(page.locator('#message')).toHaveText("This link doesn't contain a valid character.");
});
test('out of range', async ({ page }) => {
  await open(page, 'U+110000');
  await expect(page.locator('#message')).toHaveText('U+110000 is out of range. The highest code point is U+10FFFF.');
});
test('a large paste is cut and stays responsive', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('textbox').first().evaluate((el: HTMLInputElement) => {
    el.value = '中'.repeat(1_000_000);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('#row')).toContainText('Showing the first 200 characters.');
  await expect(page.locator('#row a')).toHaveCount(200);
});
test('a long list of code points says that it was cut', async ({ page }) => {
  await open(page, 'U+4E2D '.repeat(201));
  await expect(page.locator('#row')).toContainText('Showing the first 200 characters.');
});
test('one very long character says that it was cut', async ({ page }) => {
  await open(page, `a${'\u0301'.repeat(63)}`);
  await expect(heading(page)).toHaveText('Sequence of 64 code points');
  await expect(page.locator('#message')).toBeEmpty();
  await page.getByRole('textbox').first().fill(`a${'\u0301'.repeat(64)}`);
  await expect(page.locator('#message')).toHaveText('A character here is too long, so only its first 64 code points are shown.');
  await expect(heading(page)).toHaveText('Sequence of 64 code points');
});
test('searching for half of a surrogate pair', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('textbox').first().evaluate((el: HTMLInputElement) => {
    el.value = `snowman ${String.fromCharCode(0xd83d)}`;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page).toHaveURL(/#q=snowman%20%EF%BF%BD$/);
});
test('the Ogham space mark is a visible line, not an invisible space', async ({ page }) => {
  await open(page, 'U+1680');
  await expect(heading(page)).toHaveText('OGHAM SPACE MARK');
  await expect(page.locator('#details')).not.toContainText('This character is invisible.');
  await expect(page.locator('#details .stage .hexbox')).toHaveCount(0);
  await expect(page.locator('#details .stage .glyph')).toHaveText('\u1680', { useInnerText: false });
  await downloads(page).getByLabel('Font name').fill('gnu unifont');
  const preview = downloads(page).locator('.preview[data-state=ready]').first();
  await expect(preview).toBeVisible();
  expect(await draws(preview)).toBe(true);
  await page.getByRole('textbox').first().fill('U+2003');
  await expect(page.locator('#details')).toContainText('This character is invisible.');
});
test('search results have a heading, and their count is announced on its own', async ({ page }) => {
  await open(page, 'snowman');
  const results = page.locator('#results');
  await expect(results.getByRole('heading', { level: 2 })).toHaveText('Characters named "snowman"');
  await expect(results.getByRole('status')).toHaveText(/^\d+ characters found\.$/);
});
test('titlecase shows only when it differs from uppercase', async ({ page }) => {
  await open(page, 'U+0149');
  await expect(page.locator('#details dt', { hasText: 'Uppercase' })).toHaveCount(1);
  await expect(page.locator('#details dt', { hasText: 'Titlecase' })).toHaveCount(0);
  await page.getByRole('textbox').first().fill('ß');
  await expect(page.locator('#details dt', { hasText: 'Titlecase' })).toHaveCount(1);
});
test('an unassigned code point names the Unicode version', async ({ page }) => {
  await open(page, 'U+0378');
  await expect(page.locator('#details')).toContainText('Not assigned to any character as of Unicode 18.0.');
  await expect(page.locator('#details .stage .hexbox')).toHaveText('0378');
});
test('a character newer than the browser is drawn, not boxed', async ({ page }) => {
  // No browser knows U+0378, so giving it a record makes it a character from a later version of Unicode.
  await page.route('**/chars/0.json', async (r) => {
    const response = await r.fetch();
    const record = { name: 'BRAND NEW LETTER', script: 'Greek', category: 'Lo', age: '99.0' };
    await r.fulfill({ response, json: { ...await response.json(), [0x378]: record } });
  });
  await open(page, 'U+0378');
  await expect(heading(page)).toHaveText('BRAND NEW LETTER');
  await expect(page.locator('#details .stage .glyph')).toHaveText('\u0378');
  await expect(page.locator('#details .stage .hexbox')).toHaveCount(0);
});
test('a character newer than the browser asks for the fonts that have it by name', async ({ page }) => {
  // Firefox doesn't look through the installed fonts for a character it doesn't know, but uses those it is told to.
  await page.route('**/chars/0.json', async (r) => {
    const response = await r.fetch();
    const record = { name: 'BRAND NEW LETTER', script: 'Greek', category: 'Lo', age: '99.0' };
    await r.fulfill({ response, json: { ...await response.json(), [0x378]: record } });
  });
  await page.route('**/fonts/3.json', async (r) => {
    const response = await r.fetch();
    const { sets, map } = await response.json();
    const fonts: { id: number; family: string }[] = await (await page.request.get(r.request().url().replace('fonts/3.json', 'fonts.json'))).json();
    const ids = ['GNU Unifont', 'Plangothic P2'].map((family) => fonts.find((f) => f.family === family)!.id);
    await r.fulfill({ response, json: { sets: [...sets, ids.join()], map: { ...map, [0x378]: sets.length } } });
  });
  await open(page, 'U+0378');
  // Bitmap fonts come last: an older Unifont draws a box with the code point for characters it doesn't have.
  await expect(page.locator('#details .stage .glyph')).toHaveCSS('font-family', /^Hyperlegible, .*sans-serif, "Plangothic P2", Unifont$/);
  await open(page, 'é');
  await expect(page.locator('#details .stage .glyph')).toHaveCSS('font-family', /sans-serif$/);
});
test.describe('a sign that goes around a number', () => {
  const dejavu = new hb.Font(new hb.Face(new hb.Blob(new Uint8Array(DEJAVU).buffer)));
  const glyphOf = (cp: number) => {
    const buffer = new hb.Buffer();
    buffer.addText(String.fromCodePoint(cp));
    buffer.guessSegmentProperties();
    hb.shape(dejavu, buffer);
    return buffer.getGlyphInfosAndPositions()[0]!.codepoint;
  };
  // U+0301 takes no width, like a digit placed inside the sign.
  const files = { beside: remapped(DEJAVU, glyphOf, { 0x6dd: 0x4f, 0x661: 0x31 }), inside: remapped(DEJAVU, glyphOf, { 0x6dd: 0x4f, 0x661: 0x301 }) };

  /** Stands in for the browser's own choice of font, and for an installed font that is in the index. */
  async function show(page: Page, own: keyof typeof files, installed: keyof typeof files) {
    await page.route('**/stand-in-*.ttf', (r) => r.fulfill({ contentType: 'font/ttf', body: files[r.request().url().includes('beside') ? 'beside' : 'inside'] }));
    await page.goto('./');
    await page.addStyleTag({ content: `
      @font-face { font-family: Own; src: url(./stand-in-${own}.ttf); }
      @font-face { font-family: Alkalami; src: url(./stand-in-${installed}.ttf); }
      :root { --ui: Own; }` });
    await page.evaluate(() => Promise.all(['Own', 'Alkalami'].map((f) => document.fonts.load(`16px ${f}`, '\u06dd\u0661'))));
    await page.getByRole('textbox').first().fill('U+06DD U+0661');
    await expect(downloads(page).getByRole('listitem').first()).toBeVisible();
  }
  const stage = (page: Page) => page.locator('#details .stage .glyph');

  test('is drawn with a font that puts the number inside', async ({ page }) => {
    await show(page, 'beside', 'inside');
    await expect(stage(page)).toHaveCSS('font-family', 'Alkalami, Own');
  });
  test("keeps the browser's font if that puts the number inside", async ({ page }) => {
    await show(page, 'inside', 'inside');
    await page.waitForTimeout(500);
    await expect(stage(page)).toHaveCSS('font-family', 'Own');
  });
  test('skips a font that puts the number beside it', async ({ page }) => {
    await show(page, 'beside', 'beside');
    await page.waitForTimeout(500);
    await expect(stage(page)).not.toHaveCSS('font-family', /Alkalami/);
  });
});
test('a search result newer than the browser is drawn, not boxed', async ({ page }) => {
  await page.route('**/search.txt', async (r) => {
    const response = await r.fetch();
    await r.fulfill({ response, body: (await response.text()).replace(/^2603\b/m, '378') });
  });
  await open(page, 'snowman');
  const hit = page.locator('#results li').filter({ hasText: 'U+0378' });
  await expect(hit.locator('.glyph')).toHaveText('\u0378');
  await expect(hit.locator('.hexbox')).toHaveCount(0);
});
test('copying', async ({ page }) => {
  await open(page, 'é');
  await page.getByRole('button', { name: 'Copy UTF-8' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('C3 A9');
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
});
test('the code points and the character are copied by separate buttons', async ({ page }) => {
  await open(page, 'U+FDFD');
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await page.getByRole('button', { name: 'Copy code point' }).click();
  await expect.poll(copied).toBe('U+FDFD');
  await page.getByRole('button', { name: 'Copy character' }).click();
  await expect.poll(copied).toBe('\ufdfd');
  await expect(page.getByRole('button', { name: 'Copy character' })).toHaveText('Copy character');
});
test('a glyph wider than its preview is shrunk to fit', async ({ page }) => {
  await open(page, 'A');
  // Stands in for a very wide glyph, such as U+FDFD.
  await page.addStyleTag({ content: '.preview > span { letter-spacing: 6em; }' });
  await downloads(page).getByLabel('Font name').fill('dejavu');
  const preview = downloads(page).locator('.preview[data-state=ready]').first();
  await expect(preview).toBeVisible();
  const [box, text] = await preview.evaluate((el) => [el, el.firstElementChild!].map((e) => e.getBoundingClientRect().toJSON()));
  expect(text.left).toBeGreaterThanOrEqual(box.left);
  expect(text.right).toBeLessThanOrEqual(box.right);
  expect(text.width).toBeGreaterThan(box.width * 0.8);
  // Without an outline, Firefox leaves the widest glyphs blank.
  await expect(preview).toHaveCSS('-webkit-text-stroke-width', '0.01px');
});
test('alternate shapes are listed under each font that has them', async ({ page }) => {
  await open(page, '0');
  const only = async (name: string) => {
    await downloads(page).getByLabel('Font name').fill(name);
    return downloads(page).getByRole('listitem').first();
  };
  // Not which others: fonts add, rename and drop them, and a refresh of the index must not break this.
  await expect(await only('fira code')).toContainText(/Alternate shapes of 0: .*slashed/);
  await expect(await only('gnu unifont')).toContainText('GNU Unifont');
  await expect(await only('gnu unifont')).not.toContainText('Alternate shapes');
});
test('fonts are listed even if their alternate shapes fail to load', async ({ page }) => {
  await page.route('**/alternates/*.json', (r) => r.abort());
  await open(page, '0');
  await expect(downloads(page)).toContainText('Alternate shapes could not be loaded.');
  await expect(downloads(page).getByRole('listitem')).toHaveCount(50);
});

test('filtering fonts', async ({ page }) => {
  await open(page, 'A');
  await expect(downloads(page).getByRole('listitem')).toHaveCount(50);
  await downloads(page).getByRole('button', { name: /Show/ }).click();
  await expect(downloads(page).getByRole('listitem')).toHaveCount(100);
  await downloads(page).getByLabel('Font name').fill('roboto');
  await expect(downloads(page).getByRole('listitem').first()).toContainText('Roboto');
  await downloads(page).getByLabel('Category').selectOption('Monospace');
  await expect(downloads(page).getByRole('listitem')).toHaveCount(1);
  await expect(downloads(page)).toContainText('Roboto Mono');
  await downloads(page).getByLabel('Font name').fill('qqqq');
  await expect(downloads(page)).toContainText('No fonts match this filter.');
});
test('special code points', async ({ page }) => {
  await open(page, 'U+E000');
  await expect(page.locator('#details')).toContainText('Private use');
  for (const cp of ['U+0000', 'U+D83D', 'U+FFFF', 'U+0378']) {
    await page.getByRole('textbox').first().fill(cp);
    await expect(page.locator('#fonts')).toContainText('This code point has no visible glyph, so there are no fonts to list.');
  }
});
test('a combining mark sits on a dotted circle', async ({ page }) => {
  await open(page, 'U+0301');
  await expect(page.locator('#details .stage .glyph')).toHaveText('◌́');
});
test('a failed preview says so', async ({ page }) => {
  await page.unroute('https://fonts.gstatic.com/**');
  await page.route('https://fonts.gstatic.com/**', (r) => r.abort());
  await open(page, 'é');
  await expect(downloads(page).getByRole('listitem').first()).toContainText('preview unavailable');
});
test('a preview never falls back to another font', async ({ page }) => {
  // The stub font has no snowman, so its preview must look exactly like an empty one.
  await open(page, '☃');
  await downloads(page).getByLabel('Font name').fill('noto sans symbols');
  const preview = downloads(page).locator('.preview[data-state=ready]').first();
  await expect(preview).toBeVisible();
  const withText = await preview.screenshot();
  await preview.evaluate((el) => (el.textContent = ''));
  expect(withText.equals(await preview.screenshot())).toBe(true);
  // And a font that has it draws something.
  await downloads(page).getByLabel('Font name').fill('dejavu');
  const real = downloads(page).locator('.preview[data-state=ready]').first();
  await expect(real).toBeVisible();
  const drawn = await real.screenshot();
  await real.evaluate((el) => (el.textContent = ''));
  expect(drawn.equals(await real.screenshot())).toBe(false);
});
/** Whether the preview has visible pixels: it changes when its text is taken away. */
async function draws(preview: Locator) {
  const before = await preview.screenshot();
  await preview.evaluate((el) => (el.textContent = ''));
  return !before.equals(await preview.screenshot());
}
for (const [text, family] of [['👩🏽‍🚀', 'unifont upper'], ['❤️', 'dejavu'], ['a\u20d7', 'dejavu'], ['a\u20d7', 'gnu unifont'], ['1️⃣', 'gnu unifont'],
  ['\u{26116}', 'jigmo2'], ['\u{26116}', 'plangothic p1'], ['\u{323B0}', 'jigmo3'], ['\u{323B0}', 'plangothic p2']] as const) {
  test(`${text} is drawn in ${family}`, async ({ page }) => {
    await open(page, text);
    await downloads(page).getByLabel('Font name').fill(family);
    const preview = downloads(page).locator('.preview[data-state=ready]').first();
    await expect(preview).toBeVisible();
    expect(await draws(preview)).toBe(true);
  });
}
test('a letter with a mark newer than the browser is drawn whole', async ({ page }) => {
  await page.goto('./#0061-1ADE');
  await downloads(page).getByLabel('Font name').fill('gnu unifont');
  const preview = downloads(page).locator('.preview[data-state=ready]').first();
  await expect(preview).toBeVisible();
  const both = await preview.screenshot();
  await preview.evaluate((el) => (el.firstElementChild!.textContent = 'a'));
  const letter = await preview.screenshot();
  expect(both.equals(letter)).toBe(false);
  expect(await draws(preview)).toBe(true);
});
test('a GNU Unifont keycap is one image', async ({ page }) => {
  await open(page, '1️⃣');
  await downloads(page).getByLabel('Font name').fill('gnu unifont');
  await expect(downloads(page).getByRole('listitem').first()).toContainText('Draws it as one image');
});
test('emoji sequences count the fonts with only the pieces separately', async ({ page }) => {
  await open(page, '👩🏽‍🚀');
  await expect(downloads(page).getByRole('status')).toHaveText(/^\d+ fonts? draws? it as one image\. \d+ (has|have) the pieces only\.$/);
});
test('a slow lookup never replaces a later one', async ({ page }) => {
  await page.route('**/chars/13.json', async (r) => { await new Promise((f) => setTimeout(f, 1000)); await r.continue(); });
  await open(page, 'U+4E2D');
  await page.getByRole('textbox').first().fill('U+0041');
  await expect(heading(page)).toHaveText('LATIN CAPITAL LETTER A');
  await page.waitForTimeout(1500);
  await expect(heading(page)).toHaveText('LATIN CAPITAL LETTER A');
});
test('a data failure can be retried', async ({ page }) => {
  await page.route('**/chars/0.json', (r) => r.abort());
  await open(page, 'A');
  await expect(page.locator('#details')).toContainText('Could not load character data');
  await page.unroute('**/chars/0.json');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(heading(page)).toHaveText('LATIN CAPITAL LETTER A');
});

test('a tab left open during an update asks for a reload', async ({ page }) => {
  await open(page, 'A');
  await expect(heading(page)).toHaveText('LATIN CAPITAL LETTER A');
  await page.route('**/data-*/chars/13.json', (r) => r.fulfill({ status: 404 }));
  await page.getByRole('textbox').first().fill('中');
  await expect(page.locator('#details')).toContainText('This page has been updated since you opened it. Reload it to continue.');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await page.unroute('**/data-*/chars/13.json');
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(heading(page)).toHaveText('CJK UNIFIED IDEOGRAPH-4E2D');
});
test('a search after an update asks for a reload', async ({ page }) => {
  await page.route('**/search-worker*', (r) => r.fulfill({ status: 404 }));
  await open(page, 'snowman');
  await expect(page.locator('#results')).toContainText('This page has been updated since you opened it. Reload it to continue.');
  await expect(page.locator('#results').getByRole('button', { name: 'Reload' })).toBeVisible();
});
test('a search that fails for another reason can be retried', async ({ page }) => {
  await page.route('**/search-worker*', (r) => r.abort());
  await open(page, 'snowman');
  await expect(page.locator('#results')).toContainText('Could not load the search index');
  await page.unroute('**/search-worker*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#results li').first()).toContainText('U+2603');
});
test('the flag of England is not credited to every black flag', async ({ page }) => {
  await open(page, '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}');
  await expect(downloads(page).getByRole('listitem').filter({ hasText: 'Noto Color Emoji' })).toContainText('Draws it as one image');
  await expect(downloads(page).getByRole('listitem').filter({ hasText: 'GNU Unifont Upper' })).toContainText('Has the pieces only');
});
test('a kanji with a variant selector still lists fonts', async ({ page }) => {
  await open(page, '\u845B\u{E0100}');
  await expect(downloads(page).getByRole('listitem').first()).toContainText('Has the base character. This variant was not checked.');
  await expect(downloads(page).getByRole('status')).toHaveText(/^\d+ fonts? (has|have) the base character only\. \d+ were not checked for this variant\.$/);
  await downloads(page).getByLabel('Font name').fill('gnu unifont');
  await expect(downloads(page).getByRole('listitem').first()).toContainText('Has the base character, but not this variant');
});

test.describe('installed fonts', () => {
  const installed = (page: Page) => page.getByRole('region', { name: 'Installed on this device' });
  const stub = (page: Page, behaviour: 'fonts' | 'denied' | 'absent') =>
    page.addInitScript((b) => {
      const w = window as unknown as { queryLocalFonts?: unknown };
      if (b === 'absent') { delete w.queryLocalFonts; Object.defineProperty(w, 'queryLocalFonts', { value: undefined }); return; }
      w.queryLocalFonts = async () => {
        if (b === 'denied') throw new DOMException('no', 'NotAllowedError');
        const blob = async () => (await fetch('./data/font-files/dejavu-sans/9.woff2')).blob();
        return [{ family: 'Unreadable', style: 'Regular', postscriptName: 'Unreadable', blob }];
      };
    }, behaviour);

  test('unsupported browser', async ({ page }) => {
    await stub(page, 'absent');
    await open(page, 'A');
    await expect(installed(page)).toContainText("This browser can't list installed fonts. Most Chromium-based browsers on a computer can.");
  });
  test('denied', async ({ page }) => {
    await stub(page, 'denied');
    await open(page, 'A');
    await installed(page).getByRole('button', { name: 'Check my fonts' }).click();
    await expect(installed(page)).toContainText("Permission was denied, so installed fonts can't be listed.");
  });
  test('scanned', async ({ page }) => {
    await stub(page, 'fonts');
    await open(page, 'A');
    await expect(installed(page)).toContainText('Your fonts are read in this browser and never uploaded.');
    await installed(page).getByRole('button', { name: 'Check my fonts' }).click();
    await expect(installed(page)).toContainText('None of your installed fonts have it.');
    await expect(installed(page)).toContainText("1 font couldn't be read.");
    await expect(installed(page)).toContainText('Just installed a font? Restart your browser, then check again.');
  });
  test('alternate shapes of an installed font', async ({ page }) => {
    const digits = alternatesFont([['zero', 1, 3], ['onum', 1, 4]]);
    await page.addInitScript((bytes) => {
      (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts = async () => [
        { family: 'Digits', style: 'Regular', postscriptName: 'Digits', blob: async () => new Blob([new Uint8Array(bytes)]) },
      ];
    }, digits);
    await open(page, '0');
    await installed(page).getByRole('button', { name: 'Check my fonts' }).click();
    await expect(installed(page).getByRole('listitem')).toContainText('Alternate shapes of 0: slashed; old-style');
  });
  test('a font that can no longer be read says so', async ({ page }) => {
    await page.addInitScript((bytes) => {
      let reads = 0;
      const blob = async () => {
        if (reads++) throw new Error('removed');
        return new Blob([new Uint8Array(bytes)]);
      };
      (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts = async () => [
        { family: 'Digits', style: 'Regular', postscriptName: 'Digits', blob },
      ];
    }, alternatesFont([['zero', 1, 3]]));
    await open(page, '0');
    await installed(page).getByRole('button', { name: 'Check my fonts' }).click();
    await expect(installed(page).getByRole('listitem')).toContainText('Alternate shapes could not be checked.');
  });
  test('quick changes leave no outdated checks running', async ({ page }) => {
    await page.route('**/installed.ttf', (r) => r.fulfill({ body: DEJAVU }));
    await page.addInitScript(() => {
      const w = window as unknown as { queryLocalFonts: unknown; reads: number };
      const file = fetch('./installed.ttf').then((r) => r.blob());
      w.reads = 0;
      w.queryLocalFonts = async () => Array.from({ length: 40 }, (_, i) => ({
        family: `Font ${i}`, style: 'Regular', postscriptName: `Font${i}`, blob: () => { w.reads++; return file; },
      }));
    });
    await open(page, 'A');
    await installed(page).getByRole('button', { name: 'Check my fonts' }).click();
    await expect(installed(page)).toContainText('40 font families can render it.');
    await page.evaluate(() => { (window as unknown as { reads: number }).reads = 0; });
    for (const mark of ['\u0301', '\u0302', '\u0303', '\u0308']) await page.getByRole('textbox').first().fill(`q${mark}`);
    await expect(installed(page)).toContainText('40 font families can render it.');
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { reads: number }).reads)).toBeLessThan(80);
  });
});

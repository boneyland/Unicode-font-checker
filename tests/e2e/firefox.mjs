/**
 * Checks the built page in an installed Firefox over WebDriver BiDi, because Playwright only drives its own Firefox build.
 *   FIREFOX_PATH=/usr/bin/firefox node tests/e2e/firefox.mjs [screenshot.png]
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { preview } from 'vite';

const PORT = 9333;
const failures = [];
const path = process.env.FIREFOX_PATH ?? 'firefox';
const server = await preview({ preview: { port: 4175, strictPort: true }, logLevel: 'error' });
const profile = mkdtempSync(join(tmpdir(), 'ff-'));
// The dark theme, whatever the system uses. The built page follows only this, not a color-scheme set by a script.
writeFileSync(join(profile, 'user.js'), 'user_pref("layout.css.prefers-color-scheme.content-override", 0);\n');
const firefox = spawn(path, ['--headless', '--no-remote', '--profile', profile, `--remote-debugging-port=${PORT}`, 'about:blank'], { stdio: 'ignore', detached: true });
let problem = null;
firefox.on('error', (e) => { problem = e.message; });
firefox.on('exit', (code) => { if (code) problem = `it exited with code ${code}`; });

async function connect() {
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (problem) break;
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/session`);
    const ok = await new Promise((r) => { ws.onopen = () => r(true); ws.onerror = () => r(false); });
    if (ok) return ws;
  }
  throw new Error(`Firefox did not start from "${path}"${problem ? `: ${problem}` : ''}. Set FIREFOX_PATH to its program file.`);
}

let failed = null;
try {
  const ws = await connect();
  const pending = new Map();
  let id = 0;
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); pending.get(m.id)?.(m); pending.delete(m.id); };
  // No more answers come after this, so nothing may wait for one.
  ws.onclose = () => { for (const answer of pending.values()) answer({ type: 'error', message: 'Firefox closed the connection.' }); };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) return reject(new Error('Firefox closed the connection.'));
    pending.set(++id, (m) => (m.type === 'success' ? resolve(m.result) : reject(new Error(m.message))));
    ws.send(JSON.stringify({ id, method, params }));
  });
  const { capabilities } = await send('session.new', { capabilities: {} });
  const { contexts: [{ context }] } = await send('browsingContext.getTree');
  const run = async (expression) => {
    const r = await send('script.evaluate', { expression, target: { context }, awaitPromise: true });
    if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, want) => {
    let got;
    for (let i = 0; i < 50; i++) {
      got = await run(expression);
      if (typeof got === 'string' && got.includes(want)) return console.log(`ok: ${want}`);
      await sleep(200);
    }
    assert.fail(`expected "${want}", got "${got}"`);
  };
  const type = (text) => run(`{ const i = document.querySelector('#input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); }`);
  const text = (selector) => `document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`;

  await send('browsingContext.navigate', { context, url: 'http://localhost:4175/', wait: 'complete' });
  await type('é');
  await until(text('#details h2'), 'LATIN SMALL LETTER E WITH ACUTE');
  await until(text('#local'), "This browser can't list installed fonts. Most Chromium-based browsers on a computer can.");
  await type('snowman');
  await until(text('#results li'), 'U+2603');
  await run(`document.querySelector('#input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  await until(text('#details h2'), 'SNOWMAN');
  await until(text('#fonts'), 'DejaVu Sans');
  await until(`[...document.querySelectorAll('.preview')].map((e) => e.dataset.state).join()`, 'ready');
  await run('history.back()');
  await until(`document.querySelector('#input').value`, 'snowman');
  await type('👩🏽‍🚀');
  await until(text('#fonts'), 'Draws it as one image');

  // Firefox draws some emoji with the system's color font even when a black-and-white font has them.
  // Such a preview must not be shown as if the listed font drew it.
  const look = async () => {
    const [x, y, width, height] = JSON.parse(await run(`{ const r = document.querySelector('.preview').getBoundingClientRect(); JSON.stringify([r.x, r.y, r.width, r.height]); }`));
    const { data } = await send('browsingContext.captureScreenshot', { context, clip: { type: 'box', x, y, width, height } });
    // The page's own colors never have more red than blue, except in the white of the light theme.
    return run(`(async () => {
      const image = new Image(); image.src = 'data:image/png;base64,${data}'; await image.decode();
      const g = new OffscreenCanvas(image.width, image.height).getContext('2d'); g.drawImage(image, 0, 0);
      const { data } = g.getImageData(0, 0, image.width, image.height);
      let ink = false;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > data[i + 2] + 20) return 'color';
        if (Math.abs(data[i] - data[0]) > 60) ink = true;
      }
      return ink ? 'mono' : 'blank';
    })()`);
  };
  for (const [emoji, font, want] of [
    ['👩🏽‍🚀', 'Noto Emoji', 'mono'], ['👍🏿', 'Noto Emoji', 'mono'], ['👩🏻', 'Noto Emoji', 'mono'], ['👋🏽', 'Noto Emoji', 'mono'], ['🏳️‍🌈', 'Noto Emoji', 'mono'], ['😀', 'Noto Emoji', 'mono'], ['❤️', 'Noto Emoji', 'mono'],
    ['1️⃣', 'Noto Emoji', 'mono'], ['👩🏽‍🚀', 'GNU Unifont Upper', 'mono'], ['❤️', 'DejaVu Sans', 'mono'], ['👩🏽‍🚀', 'Noto Color Emoji', 'color'],
    ['1️⃣', 'GNU Unifont', 'mono'], ['a\u20d7', 'GNU Unifont', 'mono'], ['a\u20d7', 'DejaVu Sans', 'mono'], ['\u1680', 'GNU Unifont', 'mono'], ['a\u1ade', 'GNU Unifont', 'mono'],
    ['\u{26116}', 'Jigmo2', 'mono'], ['\u{26116}', 'Plangothic P1', 'mono'], ['\u{323B0}', 'Jigmo3', 'mono'], ['\u{323B0}', 'Plangothic P2', 'mono'],
  ]) {
    // This mark is newer than the browser, which would read the typed text as two characters. A link keeps them together.
    if (emoji === 'a\u1ade') {
      await run(`location.hash = '#0061-1ADE'`);
      await until(`document.querySelector('#input').value`, 'U+0061 U+1ADE');
    } else await type(emoji);
    await until(`document.querySelector('#font-name') ? 'listed' : ''`, 'listed');
    await run(`{ const f = document.querySelector('#font-name'); f.value = ${JSON.stringify(font)}; f.dispatchEvent(new Event('input')); }`);
    await until(text('#fonts .family'), font);
    await until(`(document.querySelector('.preview').dataset.state !== 'loading') + ''`, 'true');
    await run(`document.querySelector('.preview').scrollIntoView({ block: 'center' })`);
    await sleep(200);
    const failed = (await run(`document.querySelector('.preview').dataset.state`)) === 'failed';
    const got = failed ? await run(text('.preview')) : await look();
    if (got !== want) failures.push(`${emoji} in ${font}: ${got}, not ${want}`);
  }

  // Firefox draws the black parts of an installed color font in the text color, which is nearly white in the dark theme.
  const stageColor = `getComputedStyle(document.querySelector('.stage .glyph')).color`;
  await type('👨‍👩‍👧‍👦');
  await until(text('#details h2'), 'family: man, woman, girl, boy');
  await until(stageColor, 'rgb(0, 0, 0)');
  const inputColor = `getComputedStyle(document.querySelector('#input')).color`;
  await until(inputColor, 'rgb(0, 0, 0)');
  await until(`getComputedStyle(document.querySelector('#input')).caretColor`, 'rgb(236, 236, 236)');
  await type('👨‍👩‍👧‍👦 a'); // Letters would be hard to see in black.
  await until(inputColor, 'rgb(236, 236, 236)');
  await type('👨‍👩‍👧‍👦');
  await until(inputColor, 'rgb(0, 0, 0)');
  await run(`location.hash = '#1F600'`); // The box then holds a code point.
  await until(`document.querySelector('#input').value`, 'U+1F600');
  await until(inputColor, 'rgb(236, 236, 236)');
  await type('©'); // An emoji that the page's own font draws in one color.
  await until(text('#details h2'), 'COPYRIGHT SIGN');
  await until(stageColor, 'rgb(236, 236, 236)');

  await type('👨‍👩‍👧‍👦');
  await run('scrollTo(0, 0)');
  await sleep(2000);
  const { data } = await send('browsingContext.captureScreenshot', { context });
  if (process.argv[2]) writeFileSync(process.argv[2], Buffer.from(data, 'base64'));
  assert.deepEqual(failures, [], 'previews');
  console.log(`passed in Firefox ${capabilities.browserVersion}`);
} catch (e) {
  failed = e;
} finally {
  try { process.kill(-firefox.pid); } catch { /* already gone */ }
  await server.close();
  await sleep(1000);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
if (failed) console.error(failed instanceof assert.AssertionError ? failed : failed.message);
process.exit(failed ? 1 : 0);

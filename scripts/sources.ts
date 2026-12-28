import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, mkdir, rename, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const CACHE = fileURLToPath(new URL('../.cache/', import.meta.url));
export const UNICODE_VERSION = '18.0.0';
const UNICODE = `https://www.unicode.org/Public/${UNICODE_VERSION}`;
const UNIFONT = 'https://unifoundry.com/pub/unifont/unifont-18.0.02/font-builds';
const PLANGOTHIC = 'https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project/releases/download/V2.9.5795';

/** Pinned downloads. `extract` lists what to unpack from an archive; the result is then a directory. */
const SOURCES = {
  ucd: { url: `${UNICODE}/ucd/UCD.zip`, file: 'UCD.zip', extract: ['*.txt'] },
  unihan: { url: `${UNICODE}/ucd/Unihan.zip`, file: 'Unihan.zip', extract: ['Unihan_Readings.txt'] },
  'emoji-test': { url: `${UNICODE}/emoji/emoji-test.txt`, file: 'emoji-test.txt', extract: undefined },
  unifont: { url: `${UNIFONT}/unifont-18.0.02.otf`, file: 'unifont-18.0.02.otf', extract: undefined },
  'unifont-upper': { url: `${UNIFONT}/unifont_upper-18.0.02.otf`, file: 'unifont_upper-18.0.02.otf', extract: undefined },
  dejavu: {
    url: 'https://github.com/dejavu-fonts/dejavu-fonts/releases/download/version_2_37/dejavu-fonts-ttf-2.37.zip',
    file: 'dejavu-fonts-ttf-2.37.zip', extract: ['*/DejaVuSans.ttf', '*/LICENSE'], flat: true,
  },
  jigmo: { url: 'https://kamichikoichi.github.io/jigmo/Jigmo-20250912.zip', file: 'Jigmo-20250912.zip', extract: ['Jigmo2.ttf', 'Jigmo3.ttf'] },
  'plangothic-p1': { url: `${PLANGOTHIC}/PlangothicP1-Regular.ttf`, file: 'PlangothicP1-2.9.5795.ttf', extract: undefined },
  'plangothic-p2': { url: `${PLANGOTHIC}/PlangothicP2-Regular.ttf`, file: 'PlangothicP2-2.9.5795.ttf', extract: undefined },
} as const;
export type SourceName = keyof typeof SOURCES;

const exists = (path: string) => access(path).then(() => true, () => false);

async function download(url: string, path: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok || !res.body) throw new Error(`Download failed: ${res.status} ${url}`);
  await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), createWriteStream(`${path}.part`));
  await rename(`${path}.part`, path);
}

/** Path to a cached source file, or to the directory it was unpacked into. */
export async function source(name: SourceName): Promise<string> {
  const spec = SOURCES[name];
  const { url, file, extract } = spec;
  await mkdir(CACHE, { recursive: true });
  const path = CACHE + file;
  const dir = CACHE + name;
  if (extract && (await exists(dir))) return dir;
  if (!(await exists(path))) await download(url, path);
  if (!extract) return path;
  await rm(`${dir}.part`, { recursive: true, force: true });
  await run('unzip', ['-q', ...('flat' in spec ? ['-j'] : []), path, ...extract, '-d', `${dir}.part`]);
  await rename(`${dir}.part`, dir);
  return dir;
}

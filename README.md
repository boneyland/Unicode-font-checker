# Unicode font checker

A web page that tells you what a character is and which fonts can render it.

- Paste any character or emoji, type a code point (`U+1F600`, `1F600`, `0x1F600`, `\u00e9`, `\U0001F600`, `&#233;`), or search by name (`snowman`).
- Mix code points with other text, which helps with invisible characters: `a U+00AD a`. Spaces next to a code point are ignored; type `U+0020` for a real one.
- See its name, block, category, encodings, readings, emoji details and related characters.
- See which Google Fonts, GNU Unifont, DejaVu, Jigmo and Plangothic fonts have it, each with a live preview.
- See which other shapes each font has for a character, such as a slashed or old-style `0`, small caps, character variants (`cv01`) and stylistic sets (`ss01`). For Google Fonts these come from the files you download; the web fonts that Google serves leave most of them out. The features checked are `zero`, `onum`, `lnum`, `smcp`, `c2sc`, `cv01`–`cv99` and `ss01`–`ss20`; others, such as swashes (`swsh`), `salt` and historical forms (`hist`), are not, and neither are shapes that a font offers just in Apple's own format (`morx`).
- In most Chromium-based browsers on a computer, see which of your installed fonts have it. Fonts are read in the browser and never uploaded.

It is a static site: no server, accounts or analytics. Previews of Google Fonts load from Google.

## Run it

You need Node 22.18 or later and `unzip`.

```sh
npm install
npm run data    # downloads Unicode data and builds public/data (several minutes the first time, then much faster)
npm run dev
```

## Test it

```sh
npm test            # unit tests (after npm run data)
npm run test:data   # checks the generated data
npm run build
CHROMIUM_PATH=/path/to/chromium npm run test:e2e
FIREFOX_PATH=/path/to/firefox npm run test:firefox
```

## Data

| What | Where from |
|---|---|
| Characters | Unicode 18.0 (UCD, Unihan, emoji), pinned in `scripts/sources.ts` |
| Emoji keywords | CLDR 49.1, English |
| Google Fonts coverage and alternate shapes | `data/font-coverage.json`, refreshed by `node scripts/build-fonts.ts` |

Google's coverage feed is undocumented. If it changes shape, the refresh stops and the last good index stays in use.

To move to a new Unicode version, change the URLs in `scripts/sources.ts`, delete `.cache`, and run `npm run data`.

## Deploy

Pull requests are built and tested, in Chrome and Firefox too, but not deployed.

Pushing to `main` builds, tests and deploys to GitHub Pages. This needs a one-time setting: under Settings → Pages → Build and deployment, set Source to "GitHub Actions". If the first deploy ran before that and failed, run it again from the Actions tab.

The font index refreshes monthly. GitHub pauses scheduled workflows in public repositories after 60 days without activity; the site stays up, and you can turn the workflow back on from the Actions tab.

## License

Copyright © 2026 boneyland

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It comes with no warranty. See [LICENSE](LICENSE) for the full text.

SPDX-License-Identifier: `GPL-3.0-or-later`

The bundled data, fonts and libraries have their own licenses, listed in [THIRD_PARTY.md](THIRD_PARTY.md).

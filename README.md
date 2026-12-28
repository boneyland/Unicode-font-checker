# Unicode font checker

A web page that tells you what a character is and which fonts can render it.

- Paste any character or emoji, type a code point (`U+1F600`, `1F600`, `0x1F600`, `\u00e9`, `\U0001F600`, `&#233;`), or search by name (`snowman`).
- See its name, block, category, encodings, readings, emoji details and related characters.
- See which Google Fonts, GNU Unifont and DejaVu fonts have it, each with a live preview.
- In Chrome and Edge on a computer, see which of your installed fonts have it. Fonts are read in the browser and never uploaded.

It is a static site: no server, accounts or analytics. Previews of Google Fonts load from Google.

## Run it

You need Node 22.18 or later and `unzip`.

```sh
npm install
npm run data    # downloads Unicode data and builds public/data (about a minute)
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
| Google Fonts coverage | `data/font-coverage.json`, refreshed by `node scripts/build-fonts.ts` |

Google's coverage feed is undocumented. If it changes shape, the refresh stops and the last good index stays in use.

To move to a new Unicode version, change the URLs in `scripts/sources.ts`, delete `.cache`, and run `npm run data`.

## Deploy

Pushing to `main` builds, tests and deploys to GitHub Pages. In the repository settings, set Pages to deploy from GitHub Actions.

The font index refreshes monthly. GitHub pauses scheduled workflows in public repositories after 60 days without activity; the site stays up, and you can turn the workflow back on from the Actions tab.

Status, known issues and the reasons behind decisions are in [docs/project-notes.md](docs/project-notes.md).

Licenses for the bundled data and fonts are in [THIRD_PARTY.md](THIRD_PARTY.md).

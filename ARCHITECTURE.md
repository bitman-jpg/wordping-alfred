# WordPing architecture

WordPing is an Alfred 5 workflow for Apple silicon Macs with Powerpack. It looks up a word across several dictionaries and translators and includes a saved-word book with spaced review. The workflow is written in TypeScript, runs on the bundled `tjs` JavaScript runtime, and uses two small Swift helpers. It is MIT licensed.

## How a lookup flows

1. Alfred runs `src/index.ts`, the `wp` script filter. `src/query.ts` parses `:commands`, an explicit direction such as `en>ko hello`, or a plain query. `lookupDirection` in `src/multi-lookup.ts` chooses an automatic direction from the scripts used in the query and the configured native and learning languages.
2. The native language, learning language, provider order, and history limit come from Alfred workflow variables. Direct shell runs fall back to `prefs.plist`, then legacy values in `info.plist`.
3. `lookupAll` in `src/multi-lookup.ts` runs the enabled providers in parallel with `Promise.all`. `oneItemPerProvider` collapses each provider's meanings into one Alfred row. `src/multi-worker.ts` writes progress to a state file so Alfred can show results as they arrive.
4. Finished results are cached by `src/cache.ts` in `translations.json`, with a default limit of 100 entries. `src/workflow/workflow.ts` builds the Alfred result items.

## Providers enabled by default

The default order in `src/provider-order.ts` is:

`oxford, ecdict, cedict, apple, youdao, iciba, baidu, wiktionary, mymemory`

Users can reorder or remove providers. Queries containing whitespace are sent to Apple Translation, Youdao, and MyMemory under the default configuration.

| Provider | Data source | Network during lookup? |
| --- | --- | --- |
| Oxford | macOS Dictionary data through `src/oxford-dictionary.ts` | No |
| ECDICT / CC-CEDICT | SQLite indexes managed by `src/managed-dictionaries.ts` | No; their source data is downloaded during installation or update |
| Apple Translation | Local Swift helper in `src/apple-translate.swift` | No HTTP request from WordPing |
| Youdao | Website translation endpoint described below | Yes |
| iCiba | Public word page at `iciba.com/word?w=...` | Yes |
| Baidu | `fanyi.baidu.com/sug` | Yes |
| Wiktionary | `freedictionaryapi.com` | Yes |
| MyMemory | `api.mymemory.translated.net/get` | Yes |

## Youdao

`src/translator.ts` drives the Youdao provider through `src/keyless-youdao.ts`. On first use, it fetches `fanyi.youdao.com`, finds signing and response-decryption values in Youdao's website JavaScript, and requests a session from `dict.youdao.com/webtranslate/key`. Lookups post to `dict.youdao.com/webtranslate` using the website-client fields and an MD5 signature, then AES-CBC decrypt the response. For a single English or Chinese word, response code 50 falls back to `dict.youdao.com/jsonapi` through `src/youdao-dictionary.ts`.

The signing key and AES key/IV are stored in `website-session.json` in the Alfred workflow cache. `src/warmup.ts` refreshes the session when Youdao is enabled. Lookup failures retry once after bootstrapping a session, and key events are retained in a capped `*-key-events.json` log.

## Other network paths

- `src/managed-dictionaries.ts` obtains ECDICT metadata from the ECDICT GitHub repository and downloads its CSV from the repository's raw-content host. It downloads CC-CEDICT from `mdbg.net`. Downloads use `curl` with size limits, are imported into staged databases, and replace the installed database only after a complete import.
- `src/release-update.ts` checks the repository's latest release through `api.github.com`. It downloads a selected workflow from the repository's GitHub Releases path and verifies the asset's SHA-256 digest when GitHub supplies one.
- `src/preview-server.ts` binds a local HTTP server to `127.0.0.1` on a random port. It serves saved and local-dictionary preview HTML and proxies only the allowlisted iCiba word and dictionary endpoints used by the compatibility preview. It does not listen on an external interface.
- `scripts/play-online.sh` downloads pronunciation audio after the user invokes the online-pronunciation action. It uses the iCiba audio URL for an iCiba result when available and Youdao's `dictvoice` endpoint otherwise.
- `src/apple-translate.ts` and `src/word-suggestions.ts` only start their bundled local Swift helpers.

## What is stored

- The Alfred workflow cache contains `translations.json`, lookup progress and preview state, generated preview pages, and the Youdao `website-session.json` and key-event log when that provider has been used.
- The Alfred workflow data directory contains the downloaded dictionary indexes, saved words, and review state. Alfred stores the workflow settings.

Lookup text is sent to each enabled online provider. Dictionary downloads and update checks contact the hosts described above. Saved words and review progress are not sent to those services.

## Saved words and review

`src/vocabulary.ts` stores saved words. `src/review-session.ts` runs review sessions using the 1, 3, 7, 14, 30, and 60 day intervals returned by `nextReviewDays`. Reminder and workflow helper scripts are under `scripts/`.

## Build and test

`npm run build` runs `scripts/build.sh`. It bundles `src/index.ts`, `src/multi-worker.ts`, `src/warmup.ts`, and `src/preview-server.ts` with `runtime/tjs bundle --minify`; compiles the Apple Translation and word-suggestion Swift helpers; renders provider icons; embeds the current release notes in `info.plist`; and assembles `dist/`. The release archive is named `WordPing-vX.Y.Z-Apple-Silicon.alfredworkflow`.

`npm test` runs `scripts/test.sh`. It bundles and runs every `tests/*.test.ts` file under `tjs`, then runs the Python security-setup and online-audio tests and the shell review-UI, debounce, reminder, and backup-UI tests.

`tsconfig.json` uses `strict: true` and targets ES2018. Prettier supplies a consistent source format. The `tjs` runtime is currently declared as `any` in files that use it, and `noImplicitAny` is disabled; these are known typing gaps.

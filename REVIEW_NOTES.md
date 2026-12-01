# Notes for the author's code review

These are AI-assisted audit notes, not a claim that the code has been reviewed by the author. They are intended to help the author perform and record a personal review before requesting any external re-review.

## Network paths

### `src/keyless-youdao.ts`

This default provider bootstraps a website session by fetching `fanyi.youdao.com`, locating the current website JavaScript bundle, extracting its public signing and AES values, and requesting a secret signing key from `dict.youdao.com/webtranslate/key`. A lookup signs website-client fields with MD5, posts the query to `dict.youdao.com/webtranslate`, and decrypts the AES-CBC response.

- Every `fetch` made through `request` has a 12-second abort timer.
- The request identifies itself with hardcoded website-client fields: `client=fanyideskweb`, `product=webfanyi`, `yduuid=abcdefg`, `mid=1`, `screen=1`, `model=1`, `network=wifi`, and `abtest=0`.
- On a thrown lookup error, it bootstraps once more and retries once with the resulting session. Response code 50 is returned to `multi-lookup.ts`, which uses the dictionary fallback; code 50 does not itself trigger a session refresh.
- `website-session.json` stores the signing key and AES key/IV as plaintext in the Alfred cache directory. Decide whether retaining those values is acceptable.
- The provider remains in the default provider order. `warmup.ts` therefore bootstraps it during normal default warmup, and default word and sentence lookups can contact Youdao.

### `src/youdao-dictionary.ts`

This is the Youdao fallback for a single English or Chinese word. It sends the encoded query to `https://dict.youdao.com/jsonapi`, has a seven-second abort timer, checks for an exact returned headword, and returns up to eight meanings. It returns an empty result for phrases, unsupported language pairs, or a non-successful HTTP response.

### `src/translator.ts`

This module is specific to Youdao. It performs automatic-direction detection through the website response, may repeat a lookup with an explicit direction, and builds Youdao dictionary details. With the default provider order, sentence lookups call Youdao alongside Apple Translation and MyMemory. A test covers that path.

### `src/baidu-dictionary.ts`

This provider posts `kw=<query>` to `https://fanyi.baidu.com/sug` with a form content type and Baidu referer. `curl` has a five-second maximum. Apart from those fixed headers, only the query word is sent. The provider rejects phrases, unsupported directions, non-exact headwords, command failures, and invalid JSON.

### `src/iciba-dictionary.ts`

This provider fetches the public iCiba word page with a five-second abort timer and parses the `__NEXT_DATA__` JSON embedded in the page. It verifies the returned headword and restricts supplied audio URLs to HTTP(S) hosts ending in `.iciba.com`, upgrading them to HTTPS. A missing or redesigned data block, invalid JSON, a headword mismatch, or an HTTP failure produces no result rather than a partial entry.

### `src/mymemory.ts`

This provider sends the query and source/target language pair to `https://api.mymemory.translated.net/get`. It rejects queries larger than 500 UTF-8 bytes and uses an eight-second abort timer. Returned text is stripped of markup and common HTML entities before display.

### `src/dictionaries.ts`

The Wiktionary path places the source language and query in a `freedictionaryapi.com` URL and requests translations. `curl` has a seven-second maximum. It accepts only single words and returns no result on a failed command or invalid JSON.

### `src/managed-dictionaries.ts`

ECDICT metadata comes from the GitHub Contents API and the CSV download is restricted to the expected `raw.githubusercontent.com/skywind3000/ECDICT/` path. CC-CEDICT comes from the fixed MDBG HTTPS URL. `curl` follows redirects, has a 180-second maximum, and enforces 90 MB and 15 MB limits respectively.

Downloads and imported databases use temporary names. Both update paths remove download and staged files in `finally` blocks, and the installed database is replaced only after the import reaches its minimum entry count. A failed normal download/import therefore leaves the installed database intact. A process killed outside normal cleanup can leave a download file, but a later `curl --output` truncates that fixed path before reuse.

### `src/release-update.ts`

The update check fetches the latest release metadata from the repository's GitHub API with a seven-second abort timer. It accepts only the expected tag, asset name, uploaded state, and exact GitHub Releases URL. The download uses a 120-second `curl` limit.

When GitHub supplies a valid SHA-256 digest, a mismatch throws before `unzip` or `open`, and the temporary directory is removed. If the API supplies no valid digest, the current code still installs after `unzip -tq`; decide whether releases without a digest should instead be refused.

### `src/preview-server.ts` and `src/preview-handler.ts`

The server binds to `127.0.0.1` on an operating-system-selected port and requires a random token in every accepted path. It serves stored preview pages and local managed-dictionary HTML. It also proxies the iCiba word page and three allowlisted iCiba API path/host combinations for the compatibility preview, with HTTPS-only targets, redirect rejection, and a 15-second timeout. It does not bind to an external interface, but it is not a static-only server.

### `src/apple-translate.ts` and `src/word-suggestions.ts`

Both modules spawn bundled local Swift helpers and contain no HTTP client call. Apple Translation kills its helper after five seconds. Word suggestions first verifies that the helper exists and kills it after one second. This audit does not make claims about network behavior internal to macOS frameworks outside this repository.

### `scripts/idle-key-expiry.ts` and `scripts/idle-key-expiry-cron.sh`

These are developer diagnostics for measuring how long a cached Youdao website session remains usable and optionally refreshing the Alfred session daily. They write session material and logs under `~/Library/Application Support/WordPing/idle-expiry`. Neither file is referenced by the workflow, package scripts, build, tests, or user documentation. The related `probe-key-expiry*` files are likewise standalone diagnostics. Decide whether these experiments should remain in the release repository or be removed separately.

### `scripts/play-online.sh`

This user-invoked audio path was not named in the supplied checklist but does use the network. It downloads an iCiba recording for iCiba results when present; other results use `https://dict.youdao.com/dictvoice` with the query and accent. Decide whether use of that audio endpoint should remain.

## General findings

- `entry-detail.ts` is called by `translator.ts`. `preview-handler.ts` is called by `preview-server.ts` and directly tested. Neither is dead code.
- The older strings in the `providerOrder` migration list are reachable compatibility cases that migrate to the current nine-provider default.
- No unused import or clearly unreachable branch was found in the reviewed network paths. One explanatory comment in `translator.ts` that merely described the following loops was removed. Comments explaining failure isolation, session refresh reasoning, and fallback behavior remain.
- `tsconfig.json` sets `strict: true` but explicitly disables `noImplicitAny`; files using the runtime declare `tjs` as `any`. This is a known typing gap and is not partially changed here.
- Youdao remains enabled by default. This preserves the workflow's existing behavior but does not resolve the moderator's concern about the keyless mechanism.

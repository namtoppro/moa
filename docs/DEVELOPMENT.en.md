# Development guide

[한국어](DEVELOPMENT.md) · [README](../README.md) · [Contributing](../CONTRIBUTING.md)

## How one question moves

1. [Classification and memory selection](../src/lib/intelligence.ts) picks memories that match the current question. It separates a correction of an earlier turn, a follow-up on the same topic, and a request to act outside the app.
2. The [assignment tool](../integrations/dsh/runtime.ts) returns a candidate order from a single intent label. Web practice mode runs the same rules in the browser. The [route example](../examples/route.ts) calls the tool with no web server.
3. [Scoring](../src/lib/performance.ts) applies this device’s ratings and answer checks inside the candidates that can answer. See [the formula and the plugin](../integrations/dsh/README.md) (Korean).
4. [Chat handling](../src/lib/chat.ts) picks the answer path for the current mode. [Storage](../src/lib/storage.ts) writes to IndexedDB and refuses to overwrite a record another window saved first.

## Run locally

Node.js 22 or newer and npm 10 or newer. Tested here with Node 22.24 / npm 10.9 and Node 24.22 / npm 11.19. Node 26’s bundled npm 11 is also enough. You do not need npm 12. `.nvmrc` is `22`.

The web app is meant for one person at `127.0.0.1:3628` on the same computer. Binding it to a public network or sharing one server across users has not been tested.

Follow [Start](../README.md#start). Practice mode does not send chat text to the server. `npm ci` still downloads packages. Set `NEXT_TELEMETRY_DISABLED=1` to turn off Next.js telemetry. Optional variables are listed in [.env.example](../.env.example). The Android scripts and Playwright tests read the shell environment, not `.env`.

### Ollama

Install [Ollama](https://ollama.com/), then pull the model this preview calls:

```sh
ollama pull qwen3:8b
```

`qwen3:8b` is about **5.2 GB** on disk (Q4_K_M, 8.19B parameters, published tag `500a1f067a9f`). Leave enough free memory for Ollama to load it. With the Ollama server running:

```sh
npm run build
MOA_PREVIEW_LOCAL_AI=on npm start
```

**Local AI** is offered when the server finds that model at `127.0.0.1:11434`. The question and the selected context stay on this computer. If the model is missing, the app stays in practice mode. The on-device model does not look up live trains.

Shell examples are bash on macOS and Linux. On Windows, run them inside WSL2.

### Loopback gateway

The [adapter](../src/lib/gateway.ts) is off unless you set both a loopback URL and a provider list. [The UI test](../tests/gateway-ui.mjs) shows a request and a synthetic response. There is no account login and no automation of a third-party website.

`moa` in the health JSON is the name of **your** loopback process. It is not a hosted product, a DNS name, or an account. The earlier id `modutomation` is still accepted so an existing local gateway keeps working.

| Server variable | Meaning |
| --- | --- |
| `MOA_PREVIEW_GATEWAY_URL` | `http` or `https` URL of a gateway you started. Host must be `127.0.0.1`, `localhost`, or `[::1]`. |
| `MOA_PREVIEW_PROVIDERS` | Comma-separated provider ids you implemented: `adot`, `eeum`, `talktalk`. |
| `MOA_PREVIEW_GATEWAY_KEY` | Credential for that process, only if it requires one. Do not put it in a `NEXT_PUBLIC_` variable or a file you commit. |

Connect an adapter only after you know what it is allowed to do and how long it keeps data. Moa refuses any host that is not loopback. What the adapter forwards, and how long that next hop stores it, is up to you.

`GET /v1/health` must return JSON like:

```json
{ "service": "moa", "status": "ok", "harnesses": { "mirrorMode": "off" } }
```

`service` may also be `modutomation`. `mirrorMode` must be `off`.

On each question the preview sends one user message to `POST /v1/chat/completions` and opens a new session. It does not send the whole chat. Request headers:

| Header | Meaning |
| --- | --- |
| `X-Modutomation-Account` | Provider id for this call (`adot`, `eeum`, or `talktalk`). The header name is historical. It does not contact a separate service. |
| `X-Modutomation-No-Fallback` | Always `true`. Do not switch the provider. |

A response may echo `X-Modu-Provider`, `X-Modutomation-Account`, and `X-Modu-Session-Id`. If those headers are present they must match the request. `X-Modu-Fallback-Used` must be absent or `false`. `X-Modu-Harness-Synced` must be absent.

Choosing **자동 배정 → 서비스 연결** (auto-assign, then connect) shows the text and the candidate before the POST. If two candidates are shown and the first response is HTTP 502 or 503, the preview may try the second once. A dropped connection or an unchecked result is not retried.

## Checks

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm run test:budget
npm run example:route
npm run build
```

Browser tests need Playwright’s Chromium. To use a browser you already have, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to the executable (`/usr/bin/google-chrome` on many Linux machines).

```sh
npx playwright install chromium
npm run test:gateway
npm run build:phone
MOA_LIGHT=1 npm run test:phone
python3 -B mobile/android/tests/privacy_test.py
```

- `npm run test:gateway` uses its own local server and synthetic replies. No account or key.
- To check the default web app, leave the optional variables unset, run `npm start` in one terminal, and `npm run test:e2e` in another. The test also checks that the default path refuses a gateway send.
- With the local model selected, `npm run test:local` checks a synthetic memory correction and the model call.
- Android and iOS build steps are in the [mobile guide](../mobile/README.md) and the [README](../README.md#android). After both Android APKs exist, `python3 -B tests/release-artifacts.py` scans the web and app outputs. It looks for secret-shaped strings. It does not upload anything.

## Android and iOS

Android debug builds run on Linux x86_64, including Ubuntu on WSL2, and on macOS (Apple Silicon and Intel). `prepare.sh` downloads Temurin JDK 21 and the matching `aapt2` for that OS, then checks SHA-256. Linux on ARM is not supported. Native Windows is not supported. Use WSL2 there.

`MOA_LIGHT=1` skips the on-device model. Without it, prepare downloads Unsloth’s Qwen3-0.6B Q4_K_M, about **397 MB** (396,705,472 bytes), into `.local/models/`. The first APK build writes a random debug key under `.local/phone-signing/`. Do not commit that directory.

iOS needs a Mac with Xcode and the iOS 26 SDK for the build script in [mobile/ios/README.md](../mobile/ios/README.md). The simulator build is signed for the simulator only. A device build is unsigned until you sign it with your own Apple certificate.

## Suggesting a change

Add a short synthetic question that reproduces the bug, and the result you expect, as a test. When you change a rule, check that similar sentences do not move by accident. Do not attach a real user’s history, account data, a personal server address, a signing file, or a model file.

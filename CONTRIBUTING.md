# Contributing to Moa

[English](README.md) · [한국어 개발 가이드](docs/DEVELOPMENT.md) · [English development guide](docs/DEVELOPMENT.en.md)

Moa is a developer preview. Issues and pull requests are welcome in English or Korean.

## Setup

Node.js 22 or newer and npm 10 or newer. The npm that ships with Node is enough. You do not need npm 12.

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm run test:budget
npm run example:route
npm run build
```

Browser checks need Playwright Chromium, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to an existing Chrome or Chromium binary. See [docs/DEVELOPMENT.en.md](docs/DEVELOPMENT.en.md).

## Pull requests

- Add a short synthetic question and the result you expect when you change routing, memory, or answer checks. Confirm nearby sentences still classify the same way.
- Keep external error reporting off. Do not add a default network call for diagnostics, telemetry, or notifications.
- Do not commit `.env`, signing keys, model weights, APKs, or anything under `.local/`.

## What not to include

Do not attach real conversations, exported vaults, account data, gateway keys, personal server addresses, signing files, or model files to an issue or a pull request. Use synthetic sentences only.

Project code is Apache-2.0. Third-party libraries, fonts, and models keep their own licenses. See [NOTICE](NOTICE).

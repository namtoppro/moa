<p align="center"><img src="public/moa.svg" width="72" alt="Moa"></p>

# Moa

[한국어](README.ko.md)

**Moa classifies a question, pulls the memory that question needs from earlier chats, and checks arithmetic and time in the answer.** It runs on the web, Android, and iOS.

Korean local-first chat with intent routing, personal memory, and arithmetic and time checks. The developer preview runs with no provider account, API key, or model.

**Developer preview 0.1.0-preview.1** · [Run it](#start) · [Android](#android) · [Development](docs/DEVELOPMENT.en.md) · [Contributing](CONTRIBUTING.md) · [Apache 2.0](LICENSE)

<p align="center">
  <img src="docs/images/home.png" width="30%" alt="Phone start screen with example questions">
  <img src="docs/images/vault.png" width="30%" alt="Personal vault after correcting a Seoul to Busan trip to four people">
  <img src="docs/images/check.png" width="30%" alt="Check screen showing a typed 37,500 won against a calculated 38,000 won">
</p>

The screenshots are staged. Service names are routing candidates. The wrong amount on the check screen was typed in on purpose.

## Start

You need **Node.js 22 or newer** and **npm 10 or newer**. The npm bundled with Node is enough. Node 22 ships with npm 10, and Node 24 and Node 26 ship with npm 11. You do not need npm 12.

Install Node from [nodejs.org](https://nodejs.org/) or with [nvm](https://github.com/nvm-sh/nvm) (`nvm install`, then `nvm use` — this repo’s `.nvmrc` is `22`). The repo does not contain model files. Practice mode does not need one.

```sh
git clone https://github.com/namtoppro/moa.git
cd moa
npm ci --ignore-scripts
npm test
npm run example:route
npm run build
npm start
```

Open [http://127.0.0.1:3628](http://127.0.0.1:3628). While you are changing code, use `npm run dev` instead of `build` and `start`.

`npm test` runs the unit tests. `example:route` classifies the [train example](examples/route.ts) and passes only `train` into the DeepSeek Harness tool. With the stock rules it recommends 톡톡박사 (Talktalk) and lists 에이닷올 (A.Dot) next. It does not look up a train or call a service.

`npm run lint`, `npm run typecheck`, and `npm run test:budget` are the rest of the local check. See [docs/DEVELOPMENT.en.md](docs/DEVELOPMENT.en.md).

## Try this first

The example chips fill the box. They do not send until you press Send (보내기) or Enter.

1. Choose **여행 계획** (travel plan) and send it. Then send “네 명으로 바꿔” (“change it to four people”).
2. Start **새 대화** (new chat) and send **기차 찾기** (find a train). In **배정 근거** (why this assignment), confirm the party size is 4 and which memory was used.
3. Open **내 볼트** (my vault) and press the eye next to the party size. A new chat should no longer include that memory on its own.
4. Send “12500 * 3 + 500은 얼마야?” and, in the assignment details, record the answer yourself. Typing 37,500 shows the gap from the checked value 38,000. A rating you enter yourself wins over the automatic check.

## Where the work happens

| Path | Assignment and answer |
| --- | --- |
| Web, default | The browser runs the rules and shows a practice answer. The conversation text is not sent to a server. |
| Web, local AI | Optional. The local server runs the harness and answers with Ollama’s Qwen3 8B on this computer. The `qwen3:8b` download is about **5.2 GB** (Q4_K_M). |
| Mobile | The app runs the harness on the device. It answers with practice text, the Android on-device model, or Apple Foundation Models on a supported iPhone. |
| Dev connection | Optional loopback gateway you run yourself. Off unless you set it. Confirm the text and the candidate before anything leaves the machine. |

This preview has no A.Dot, Talktalk, or E-um Cube account login, no browser automation of those products, and no external error reporting. It is independent of those companies. To connect another service, bring an interface you are allowed to use. The [synthetic gateway test](tests/gateway-ui.mjs) checks the confirm-and-send path without a real account.

### Local AI (optional)

Practice mode is the default and needs no model. To answer with a local model:

1. Install [Ollama](https://ollama.com/).
2. `ollama pull qwen3:8b` — about 5.2 GB on disk. Leave enough free memory for Ollama to load that model.
3. Keep Ollama running, then:

```sh
npm run build
MOA_PREVIEW_LOCAL_AI=on npm start
```

If the server cannot find `qwen3:8b` at `127.0.0.1:11434`, the app stays in practice mode. The model does not look up live trains. See [.env.example](.env.example).

### Loopback gateway (optional)

Off by default. It is not a product you install. The health check expects JSON `{"service":"moa","status":"ok","harnesses":{"mirrorMode":"off"}}`. The older id `modutomation` is still accepted. Request headers are documented in the [development guide](docs/DEVELOPMENT.en.md#loopback-gateway).

## Android

The debug APK builds on **Linux x86_64** (including Ubuntu on WSL2) and **macOS** (Apple Silicon and Intel). You need Python 3, `curl`, `tar`, `zip`, and `unzip`. JDK 21 is downloaded into `.local/` on the first run, or set `JAVA_HOME` to a JDK 21 you already have. The first build creates a random debug key at `.local/phone-signing/debug.p12`. It is only for local install. The same key is required to upgrade that install. Do not commit it.

Linux on ARM is not supported: the pinned `aapt2` binary is x86_64. Native Windows (PowerShell or Git Bash) is not supported, because debug signing uses POSIX file permissions. On Windows, use WSL2 and run the commands below inside the Linux filesystem.

Light build (no on-device model):

```sh
MOA_LIGHT=1 bash mobile/android/prepare.sh
MOA_LIGHT=1 npm run build:android
```

That writes `dist/android/Moa-Light.apk` (package `kr.moa.preview`, Android 9 or newer). A second build with the same commands reuses the cached tools.

Build with the on-device model (Qwen3-0.6B Q4_K_M, about **397 MB**, 396,705,472 bytes):

```sh
bash mobile/android/prepare.sh
npm run build:android
```

That writes `dist/android/Moa.apk`. The weight file is downloaded to `.local/models/` and is not in Git. iOS still needs a Mac with Xcode. See [mobile/ios/README.md](mobile/ios/README.md) and [mobile/README.md](mobile/README.md).

## Records

- Chats and ratings stay in the browser or app vault on this device. They are not synced. An export is an unencrypted JSON copy.
- The on-device error log keeps a timestamp, an error kind, and a service id when there is one. It is not sent to a server. Entries older than 7 days are dropped while you use the app.
- Scores start from a [fixed table](src/lib/benchmark.ts) and then include ratings on this device. The starting numbers are routing hints from one comparison, not a current product ranking.
- Checks cover [arithmetic](src/lib/check-math.ts) and [dates and times](src/lib/check-time.ts) when a rule can decide. Ambiguous questions and practice answers are not auto-scored.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [development guide](docs/DEVELOPMENT.en.md). In an issue, use a synthetic question and the steps to reproduce it. Do not post a real conversation, an exported vault, or a secret.

Code in this repository is [Apache License 2.0](LICENSE). Libraries, fonts, and models keep their own licenses. [Notices](NOTICE)

# 개발 가이드

[English](DEVELOPMENT.en.md) · [README](../README.ko.md)

## 질문 한 건이 지나가는 경로

1. [분류와 기억 선택](../src/lib/intelligence.ts)이 현재 질문과 관련된 기억을 고릅니다. 이전 발화 정정, 같은 주제의 후속 질문, 실행 요청을 구분합니다.
2. [배정 도구](../integrations/dsh/runtime.ts)는 분류값 하나로 후보 순서를 반환합니다. 웹 연습 모드에서는 브라우저가 같은 규칙을 사용합니다. [실행 예제](../examples/route.ts)는 웹 서버 없이 도구만 호출합니다.
3. [점수 계산](../src/lib/performance.ts)이 답변 가능한 후보 안에서 사용자 평가와 검산 결과를 반영합니다. [계산식과 플러그인](../integrations/dsh/README.md)을 참고하세요.
4. [대화 처리](../src/lib/chat.ts)가 모드에 맞는 답변 경로를 결정합니다. [저장소](../src/lib/storage.ts)는 IndexedDB에 기록을 저장하고 다른 창에서 먼저 수정한 기록을 덮어쓰지 않도록 버전을 확인합니다.

## 로컬 실행

Node.js 22 이상과 npm 10 이상이 필요합니다. Node에 들어 있는 npm이면 됩니다. npm 12는 필요 없습니다. `.nvmrc`는 22입니다. 웹은 같은 컴퓨터의 `127.0.0.1:3628`에서 한 사람이 사용하는 환경을 전제로 합니다. 인터넷에 직접 노출하거나 여러 사용자가 서버를 공유하는 구성은 검증하지 않았습니다.

기본 실행은 [시작하기](../README.md#시작하기)를 따라 주세요. 연습 모드에서 서버로 보내는 채팅 질문은 없습니다. 설치 시에는 npm 패키지 다운로드가 필요합니다. Next.js 자체 텔레메트리를 끄려면 `NEXT_TELEMETRY_DISABLED=1`을 설정합니다.

### Ollama 사용하기

같은 컴퓨터의 Ollama에 `qwen3:8b`가 설치되어 있고 로컬 서버가 실행 중일 때 아래처럼 실행합니다. 필요한 경우 먼저 `ollama pull qwen3:8b`로 모델을 받으세요. 디스크에서 약 5.2GB(Q4_K_M, 파라미터 8.19B)입니다. Ollama가 모델을 올릴 메모리도 필요합니다. 이 예제는 macOS와 Linux 셸 기준입니다. Windows에서는 WSL2 안에서 실행합니다.

```sh
npm run build
MOA_PREVIEW_LOCAL_AI=on npm start
```

웹 서버가 `127.0.0.1:11434`에서 모델을 찾으면 **로컬 AI**가 선택됩니다. 질문과 선택한 문맥을 이 컴퓨터의 모델로 전달합니다. 모델을 찾지 못하면 연습 모드를 유지합니다. 기기 모델은 실시간 열차 조회를 수행하지 않습니다.

### 루프백 게이트웨이 인터페이스

웹 서버의 [어댑터](../src/lib/gateway.ts)는 기본적으로 비활성화됩니다. [테스트 구현](../tests/gateway-ui.mjs)에서 요청과 응답 예제를 볼 수 있습니다. 계정 로그인이나 타사 웹 화면 자동화는 제공하지 않습니다.

| 서버 환경 변수 | 의미 |
| --- | --- |
| `MOA_PREVIEW_GATEWAY_URL` | 직접 실행한 게이트웨이의 HTTP 또는 HTTPS 주소. 호스트는 `127.0.0.1`, `localhost`, `[::1]`만 사용합니다. |
| `MOA_PREVIEW_PROVIDERS` | 구현한 후보 ID를 쉼표로 구분합니다. 가능한 ID는 `adot`, `eeum`, `talktalk`입니다. |
| `MOA_PREVIEW_GATEWAY_KEY` | 해당 서버에 필요한 경우에만 지정하는 인증값입니다. 브라우저용 변수나 저장소 파일에 넣지 마세요. |

사용 권한과 데이터 보관 범위를 확인한 어댑터만 연결하세요. 루프백 주소 제한은 모아에서 어댑터까지 적용됩니다. 어댑터가 다른 서버에 전달하는 데이터나 그 서버의 보관 기간은 운영자가 별도로 관리합니다.

- `GET /v1/health`는 `{"service":"moa","status":"ok","harnesses":{"mirrorMode":"off"}}`를 반환해야 합니다. `moa`는 직접 띄운 루프백 프로세스의 이름입니다. 설치할 제품이나 계정이 아닙니다. 예전 id `modutomation`도 그대로 받습니다.
- 요청 헤더 `X-Modutomation-Account`는 이번 호출의 업체 id(`adot`, `eeum`, `talktalk`)입니다. `X-Modutomation-No-Fallback`은 항상 `true`이며, 업체를 바꾸지 말라는 뜻입니다. 헤더 이름은 예전 내부 id에서 왔습니다. 그 이름으로 된 외부 서비스에 접속하지 않습니다.
- **자동 배정 → 서비스 연결**을 선택하면 질문마다 내용과 후보를 보여 줍니다. 확인 후 `POST /v1/chat/completions`로 보냅니다. 질문마다 새 세션을 만들며 대화 전체를 전송하지 않습니다.
- 후보가 둘로 표시된 경우 첫 요청이 HTTP 502 또는 503이면 두 번째 후보로 한 차례 더 보낼 수 있습니다. 연결이 끊기거나 결과를 확인하지 못하면 다시 보내지 않습니다.

## 검증

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm run test:budget
npm run example:route
npm run build
```

브라우저 시험에는 Playwright Chromium이 필요합니다. 기존 Chromium을 사용하려면 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`에 실행 파일 경로를 지정합니다.

```sh
npx playwright install chromium
npm run test:gateway
npm run build:phone
MOA_LIGHT=1 npm run test:phone
python3 -B mobile/android/tests/privacy_test.py
```

- `npm run test:gateway`는 자체 로컬 서버와 합성 응답을 사용합니다. 실제 계정과 키는 필요 없습니다.
- 웹 기본값을 확인하려면 위의 선택적 환경 변수를 설정하지 않은 채 한 터미널에서 `npm start`를 실행하고 다른 터미널에서 `npm run test:e2e`를 실행합니다. 기본 경로에서 게이트웨이 전송이 거절되는지도 검사합니다.
- 모델을 선택한 서버에서는 `npm run test:local`로 합성 대화의 기억 정정과 모델 호출을 확인합니다.
- [모바일 가이드](../mobile/README.md)에 Android 및 iOS 빌드와 검증 방법이 있습니다. Android 경량판은 Linux x86_64(WSL2 포함)와 macOS에서 빌드됩니다. 두 Android 빌드를 모두 마친 뒤 `python3 -B tests/release-artifacts.py`로 웹·앱 파일을 검사할 수 있습니다.

## 변경 제안

오류를 재현하는 짧은 합성 질문과 기대 결과를 테스트에 추가하세요. 규칙을 변경할 때는 비슷한 문장에 의도치 않은 영향을 주지 않는지도 확인합니다. 이슈와 기여에는 실제 사용자의 기록, 계정 정보, 개인 서버 주소, 서명 파일, 모델 파일을 첨부하지 마세요.

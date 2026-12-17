<p align="center"><img src="public/moa.svg" width="72" alt="모아"></p>

# 모아 · Moa

[English](README.md)

**질문을 분류하고, 이전 대화에서 필요한 기억을 골라 쓰고, 답변을 검산하는 한국어 채팅 앱입니다.** 웹, Android, iOS에서 실행할 수 있습니다.

Korean local-first chat with intent routing, personal memory, and arithmetic and time checks. The developer preview runs without a provider account or API key.

**개발자 프리뷰 0.1.0-preview.1** · [실행 방법](#시작하기) · [모바일 빌드](mobile/README.md) · [하네스](integrations/dsh/README.md) · [개발 가이드](docs/DEVELOPMENT.md) · [Apache 2.0](LICENSE)

<p align="center">
  <img src="docs/images/home.png" width="30%" alt="모바일 시작 화면과 질문 예시">
  <img src="docs/images/vault.png" width="30%" alt="서울에서 부산으로 가는 여행의 인원을 4명으로 정정한 개인 볼트">
  <img src="docs/images/check.png" width="30%" alt="직접 입력한 37,500원과 계산 결과 38,000원의 차이를 표시하는 검산 화면">
</p>

화면은 합성 예시로 촬영했습니다. 서비스 이름은 배정 후보를 나타냅니다. 검산 화면의 오답은 테스트를 위해 직접 입력했습니다.

## 시작하기

Node.js 22 이상과 npm 10 이상이 필요합니다. Node에 함께 들어 있는 npm이면 됩니다. Node 22에는 npm 10이, Node 24와 Node 26에는 npm 11이 들어 있습니다. npm 12를 따로 설치하지 않아도 됩니다.

[nodejs.org](https://nodejs.org/)에서 받거나 [nvm](https://github.com/nvm-sh/nvm)으로 `nvm install` 한 뒤 `nvm use`를 실행합니다. `.nvmrc`는 22입니다. 저장소에 모델 파일은 들어 있지 않습니다. 연습 모드에는 모델이 필요 없습니다.

```sh
git clone https://github.com/namtoppro/moa.git
cd moa
npm ci --ignore-scripts
npm test
npm run example:route
npm run build
npm start
```

브라우저에서 [http://127.0.0.1:3628](http://127.0.0.1:3628)을 엽니다. 코드를 바꿔 가며 실행할 때는 빌드와 시작 명령 대신 `npm run dev`를 사용합니다.

`example:route`는 [열차 질문 예제](examples/route.ts)를 분류하고 DeepSeek Harness의 도구에 `train`만 넘깁니다. 초기 설정에서는 톡톡박사를 추천하고 에이닷올을 다음 후보로 표시합니다. 실제 열차 조회나 서비스 호출은 일어나지 않습니다.

## 첫 대화에서 확인할 것

예시 칩은 입력창에 문장만 채웁니다. 보내기 버튼이나 Enter로 직접 전송합니다.

1. **여행 계획** 예시를 고른 뒤 보내고, “네 명으로 바꿔”라고 입력합니다.
2. **새 대화**에서 **기차 찾기**를 보냅니다. 배정 근거에서 여행 인원이 4명으로 바뀌었는지, 어떤 기억이 반영됐는지 확인합니다.
3. **내 볼트**에서 인원 옆의 눈 모양을 누릅니다. 새 대화에서는 해당 기억이 자동으로 포함되지 않습니다.
4. “12500 * 3 + 500은 얼마야?”를 보내고 배정 근거에서 답변을 직접 기록합니다. 37,500을 넣으면 검산값 38,000과 차이가 표시됩니다. 직접 평가를 남기면 그 점수가 우선합니다.

## 어디에서 처리하나요?

| 경로 | 배정과 답변 |
| --- | --- |
| 웹 기본값 | 브라우저에서 규칙을 실행하고 예시 답변을 표시합니다. 대화 원문을 서버에 보내지 않습니다. |
| 웹 로컬 AI | 선택하면 로컬 서버가 하네스를 실행하고 같은 컴퓨터의 Ollama Qwen3 8B로 답합니다. `qwen3:8b`는 약 5.2GB입니다. |
| 모바일 | 앱 안에서 하네스를 실행합니다. 연습 모드, Android 기기 모델, 지원되는 iPhone의 기기 모델 중 사용할 수 있는 경로로 답합니다. |
| 개발용 연결 | 직접 실행한 루프백 게이트웨이에만 연결할 수 있습니다. 기본값은 꺼짐입니다. 외부 전송 전에 내용과 후보를 확인합니다. |

이 프리뷰에는 에이닷올·톡톡박사·이음큐브 계정 로그인, 웹 채팅 자동 조작, 외부 오류 제보 기능이 없습니다. 각 업체와 독립된 프로젝트입니다. 다른 서비스에 연결하려면 직접 사용할 권한이 있는 인터페이스를 준비해야 합니다. [합성 게이트웨이 시험](tests/gateway-ui.mjs)으로 실제 계정 없이 전송 확인과 대체 경로를 검증할 수 있습니다.

로컬 AI와 게이트웨이 변수는 [.env.example](.env.example)과 [개발 가이드](docs/DEVELOPMENT.md)에 있습니다. 게이트웨이 상태 확인의 `service` 값은 `moa`입니다. 예전 이름 `modutomation`도 받습니다. 설치할 별도 제품이 아닙니다.

## Android

경량판은 Linux x86_64(WSL2의 Ubuntu 포함)와 macOS(Apple Silicon, Intel)에서 빌드할 수 있습니다. 처음 실행하면 JDK 21을 `.local/`에 받습니다. 이미 JDK 21이 있으면 `JAVA_HOME`을 지정합니다. 모델이 없는 경량판:

```sh
MOA_LIGHT=1 bash mobile/android/prepare.sh
MOA_LIGHT=1 npm run build:android
```

기기 모델을 넣으면 Qwen3-0.6B Q4_K_M 약 397MB를 받습니다. Linux ARM과 Windows 네이티브(PowerShell, Git Bash)는 지원하지 않습니다. Windows에서는 WSL2를 사용합니다. 자세한 내용은 [모바일 가이드](mobile/README.md)를 보세요.

## 기록과 평가

- 대화와 평가는 현재 브라우저나 앱의 개인 볼트에 저장됩니다. 다른 기기와 자동으로 동기화되지 않습니다. 기록을 내보내면 암호화되지 않은 JSON 사본이 생깁니다.
- 기기 오류 로그에는 시각, 오류 종류, 해당 시 서비스 식별자만 남습니다. 앱을 사용할 때 7일이 지난 기록을 정리합니다. 네트워크로 보내지 않습니다.
- 10개 분야별 10문항의 [초기 점수](src/lib/benchmark.ts)에 이 기기에서 쌓인 평가를 반영합니다. 초기값은 한 차례 비교에서 얻은 배정 참고값입니다. 최신 서비스 성능 순위를 보증하지 않습니다.
- 검산은 [산술](src/lib/check-math.ts)과 [날짜·시간](src/lib/check-time.ts) 중 규칙으로 확인 가능한 범위에만 적용됩니다. 애매한 질문과 연습용 예시 답변은 자동 채점에서 제외합니다.

## 개발에 참여하기

[CONTRIBUTING.md](CONTRIBUTING.md)와 [개발 가이드](docs/DEVELOPMENT.md)에서 구성, 모드 설정, 테스트 방법을 확인할 수 있습니다. 이슈에는 합성 질문과 재현 절차를 적어 주세요. 실제 대화, 내보낸 볼트, 비밀값은 올리지 마세요.

프로젝트 코드는 [Apache License 2.0](LICENSE)을 따릅니다. 외부 라이브러리, 글꼴, 모델은 각각의 라이선스를 따릅니다. [고지 및 출처](NOTICE)

# 모아 프리뷰 · 모바일

[English commands](../README.md#android) · [English development guide](../docs/DEVELOPMENT.en.md#android-and-ios)

Android와 iPhone에서 연습 모드로 배정, 기억, 검산을 확인할 수 있다. 별도 계정이나 실행 중인 PC 서버는 필요 없다. 화면에 표시되는 서비스 이름은 하네스가 추천한 대상이다. 앱이 해당 서비스에 질문을 보내거나 대화를 불러오지 않는다.

| 대상 | 답변 생성 | 빌드 결과 |
| --- | --- | --- |
| Android 경량판 | 연습 예시 | `dist/android/Moa-Light.apk` |
| Android 모델 포함판 | 연습 예시 또는 기기 내 Qwen3 0.6B | `dist/android/Moa.apk` |
| [iPhone](ios/README.md) | 연습 예시 또는 지원 기기의 Apple Foundation Models | 시뮬레이터용 또는 서명 전 `Moa.app` |

## 시작하기

저장소 루트에서 Node.js 22 이상, npm 10 이상으로 실행한다. Node에 들어 있는 npm이면 된다. 아래 검사는 Android SDK나 모델 파일 없이 Chromium에서 합성 질문을 사용한다. Playwright용 Chromium이 이미 있다면 브라우저 설치 단계는 생략한다. 다른 Chromium을 쓰려면 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`에 실행 파일 경로를 지정한다. Chrome이 `/usr/bin/google-chrome`이면 그 경로를 넣으면 된다.

```sh
npm ci --ignore-scripts
npx playwright install chromium
npm run build:phone
MOA_LIGHT=1 npm run test:phone
```

`build:phone`은 앱에서 읽을 정적 파일을 `dist/phone`에 만든다. `test:phone`은 로컬 서버와 새 브라우저 프로필에서 대화 저장, 정정, 기억 제외, 복사, 내보내기, 검산과 평가 후 재배정을 검사한다. 서버는 테스트가 끝나면 닫힌다. 실제 휴대폰이나 운영체제의 파일 저장 창을 검사하지는 않는다.

## Android 빌드

Linux x86_64(WSL2의 Ubuntu 포함)와 macOS(Apple Silicon, Intel)에서 빌드한다. Python 3, curl, tar, zip, unzip이 필요하다. Android 9 이상을 대상으로 하며 최신 WebView를 권장한다. 처음에는 모델을 내려받지 않는 경량판으로 시작한다.

Linux ARM은 고정해 둔 aapt2가 x86_64 바이너리라 빌드할 수 없다. Windows의 PowerShell이나 Git Bash도 지원하지 않는다. 디버그 서명이 POSIX 파일 권한을 쓰기 때문이다. Windows에서는 WSL2(x86_64) 리눅스 파일 시스템 안에서 같은 명령을 실행한다.

```sh
MOA_LIGHT=1 bash mobile/android/prepare.sh
MOA_LIGHT=1 npm run build:android
```

기기 AI를 포함하려면 아래 명령으로 준비하고 빌드한다. 모델 파일은 약 397 MB다. 웹 번들 테스트도 파일을 감지해 실제 생성 경로를 검사한다.

```sh
bash mobile/android/prepare.sh
npm run build:android
npm run test:phone
```

- 준비 단계에서 이 컴퓨터용 Temurin JDK 21, Android 빌드 도구와 API 36 참조 파일을 `.local`에 저장한다. 내려받은 파일의 SHA-256을 확인한다. Linux에서는 Linux용 aapt2를, Mac에서는 macOS용 aapt2를 받는다. 기존 JDK 21을 쓰려면 `JAVA_HOME`을, 기존 플랫폼 jar를 쓰려면 `ANDROID_JAR`를 지정한다.
- 두 APK는 패키지 이름이 `kr.moa.preview`로 같다. 서명은 로컬 개발용이며 같은 설치를 업데이트하려면 같은 서명이 필요하다. 모델과 서명 파일은 Git에 올리지 않는다.
- 기기 AI는 [Unsloth Qwen3-0.6B Q4_K_M](https://huggingface.co/unsloth/Qwen3-0.6B-GGUF)과 [wllama](https://github.com/ngxson/wllama)를 사용한다. 입력은 선택된 기억을 합해 1,600자 이내이며 Android의 출력 한도는 160토큰이다.

## 앱에서 확인하기

1. 연습 모드에서 “서울에서 부산으로 세 명이 여행 가”라고 한 뒤 “네 명으로 바꿔”라고 입력한다. 앱을 다시 열고 “그 부산 여행, 아침 기차 두 편만 찾아줘”라고 묻는다. 인원이 4명으로 반영되는지 확인한다. 실시간 시간표는 조회하지 않는다.
2. **내 볼트**에서 인원을 제외한 뒤 새 대화에서 같은 질문을 한다. 이전 인원이 자동으로 붙지 않아야 한다.
3. “12500 * 3 + 500은 얼마야?”를 입력한다. **배정 근거**에서 답변을 직접 기록할 때 37,500을 넣으면 38,000과의 불일치가 표시된다.

## 처리와 저장

[DeepSeek Harness 도구](../integrations/dsh/runtime.ts)는 질문 유형 하나만 받아 기기 안에서 배정한다. WebKit과 Chromium에서 같은 객체 판정을 쓰도록 [번들 스크립트](web/build.mjs)가 DSH의 생성자 검사를 로컬 빌드 시 조정한다. 의존성 갱신 후 대상 코드가 달라지면 빌드를 중단한다. 라이선스 고지는 앱의 `script.js.LEGAL.txt`에 포함된다.

대화와 평가는 앱 안의 웹 저장소에 남고 다른 기기로 자동 동기화되지 않는다. 앱 자체의 추가 암호화는 없다. 앱이나 데이터를 지우면 기록을 잃을 수 있다. 내보낸 JSON은 암호화되지 않은 별도 사본이다. 저장 위치와 클라우드 동기화 설정을 확인한다. 앱에서 JSON을 다시 불러오는 기능은 없다.

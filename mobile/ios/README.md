# 모아 프리뷰 iPhone 빌드

앱에 포함된 화면과 하네스를 `moa://app/index.html`에서 실행한다. 실행 중 웹 서버나 같은 네트워크의 컴퓨터가 필요 없다. 앱의 번들 ID는 `kr.moa.preview`이고 배포 대상은 iOS 17 이상이다.

## 로컬 빌드

Swift 6 및 Foundation Models가 포함된 iOS 26 이상 SDK가 필요하다. Mac에서 저장소 루트의 의존성을 설치한 뒤 실행한다. 스크립트는 기본으로 `/Applications/Xcode.app/Contents/Developer`를 쓰며 다른 경로는 `DEVELOPER_DIR`로 지정한다.

```sh
npm run build:phone
mobile/ios/test.sh
mobile/ios/build.sh iphoneos
```

- `test.sh`는 `build.sh`를 실행해 `mobile/ios/.build/iphonesimulator/Moa.app`을 만든다. 시뮬레이터용 임시 서명만 사용한다. 빌드만 할 때는 `mobile/ios/build.sh`를 실행한다.
- 기기용 `mobile/ios/.build/iphoneos/Moa.app`은 무서명 빌드다. 실제 iPhone에 설치하려면 기기용 서명과 프로비저닝이 필요하다.
- 시뮬레이터 런타임이 설치되어 있고 테스트할 가상 iPhone 하나가 켜져 있다면 아래 명령으로 실행할 수 있다. 런타임은 자동 설치하지 않는다.

```sh
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
xcrun simctl list runtimes
xcrun simctl install booted mobile/ios/.build/iphonesimulator/Moa.app
xcrun simctl launch booted kr.moa.preview
```

## 저장과 외부 연결

- [LocalWeb.swift](LocalWeb.swift)가 앱 번들 내부의 정적 파일만 제공한다. 허용된 첫 화면 이외의 탐색, 외부 리소스와 네트워크 연결은 탐색 정책, WebKit 차단 규칙과 CSP로 제한한다.
- 같은 앱에서 같은 주소와 기본 영구 WebKit 저장소를 사용해 재시작 후 IndexedDB를 다시 연다. 앱을 지우거나 저장소를 비우면 기록이 사라질 수 있다. 기기 간 동기화는 없다.
- [Moa.swift](Moa.swift)는 기본 화면의 `moaExport` 요청에 iOS 파일 저장 창을 연다. JSON은 별도 암호화 없이 복사되므로 저장 위치를 확인해야 한다. 사용자가 클라우드 드라이브를 고르면 해당 드라이브가 파일을 동기화할 수 있다.
- iOS 26 이상에서 [SystemLanguageModel](https://developer.apple.com/documentation/foundationmodels/systemlanguagemodel)이 사용 가능할 때만 `moaAi`를 등록한다. 각 질문은 별도 세션에서 처리한다. 모델을 쓸 수 없으면 연습 답변과 하네스 배정, 기억 기능을 이용할 수 있다.

## 검증 범위

[WebProbe.swift](Tests/WebProbe.swift)는 macOS WebKit에서 앱과 같은 로컬 호스트와 빌드된 화면을 사용한다. 첫 프로세스에서 여행 계획을 고르면 이음큐브와 3명이 표시되고 두 번째 프로세스에서 기차 찾기를 고르면 톡톡박사와 3명이 표시되어야 한다. 임시 저장소는 검증 후 제거한다. UUID 생성, 배정 우선순위, 로컬 데이터 URL의 fetch 차단과 합성 JSON의 메시지 수신도 확인한다.

iOS 런타임 또는 실제 iPhone의 화면·키보드, 파일 저장 창, 온디바이스 모델 응답은 이 검사에 포함되지 않는다.

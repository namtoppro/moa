# DeepSeek Harness에서 자동 배정 시험하기

## 앱 서버에서 자동 배정하기

[서버용 함수](./runtime.ts) `routeWithDsh('train')`는 `@deepseek-ai/cordis@4.2.1`과 `@deepseek-ai/dsh-tools@0.3.0-rc.2`를 사용한다. 요청마다 독립된 Cordis 환경에 `modu_dispatch`를 등록하고 `ctx.tools.execute()`로 실행한 뒤 환경을 정리한다. 도구는 [로컬 배정 규칙](../../src/lib/intelligence.ts)에 따라 `{"provider":"talktalk","alternatives":["adot"]}`를 반환한다.

도구에 전달하는 입력은 앱에서 분류한 `{"intent":"train"}`뿐이다. 이 단계에서는 모델이나 외부 서비스를 호출하지 않는다. 동의 여부와 서비스 연결 상태는 앱이 별도로 확인한다. 프로젝트 루트에서 `node --import tsx --test tests/dsh-runtime.test.ts`로 공식 라이브러리 실행과 입력 범위를 검증할 수 있다.

앱은 도구에서 받은 후보 순서에 [분야별 초기값](../../src/lib/benchmark.ts)과 [현재 기기의 평가](../../src/lib/performance.ts)를 적용한다. 초기값은 배정 규칙에 들어 있다. 기기별 점수는 도구 실행 후에 반영하며, 별도 호스트에서 플러그인만 실행하면 개인 평가는 적용되지 않는다.

## 배정 점수 계산

- [초기값](../../src/lib/benchmark.ts)은 분야별 10문항의 60점 만점 합계를 저장한다. 일반 질문은 세 곳 모두 30점으로 시작하고 열차 조회는 교통 점수를 공유한다. 지원 대상과 연결 허용 목록이 점수에 앞선다.
- [기기별 계산](../../src/lib/performance.ts)에서 품질은 `(초기 평균 × 10 + 평가 합계) ÷ (10 + 평가 건수)`다. 같은 답변은 한 번만 센다. 직접 평가가 검산보다 우선하며 미평가·연습 예시·중단은 평균에 넣지 않는다. 기기 AI는 별도 집계한다.
- 배정 점수는 `품질 × (10 + 연결 성공 건수) ÷ (10 + 연결 성공 건수 + 일시 장애 건수)`다. 모아 게이트웨이의 502·503 장애만 반영한다. 대체 업체에서 답하면 실제 답한 곳에 평가를 귀속한다. 외부 전송을 확인한 후 후보나 관련 기억이 달라지면 다시 확인한다.
- 원문에서 다시 집계하므로 삭제한 평가의 영향은 남지 않는다. 기기·브라우저 간에 합산하지 않는다. 초기값에는 개인 대화나 300건의 답변 본문이 들어 있지 않다.

## 별도 DSH 호스트에 선택형 플러그인 등록하기

[플러그인](./plugin.ts) `modu_route`는 질문과 선택적으로 제공한 이전 발화를 받아 앱과 같은 규칙을 실행한다. 앱 서버에서 자동 배정만 사용할 때는 아래 등록 절차를 건너뛴다.

[공식 로컬 플러그인 안내](https://github.com/deepseek-ai/deepseek-harness/blob/5cbf6b8d614020bb10f4c1343b0f26c61a40767f/docs/user/develop/basic/index.md)의 소스 빌드 환경을 기준으로 했다.

1. 아래 내용을 별도 `cordis.yml`에 저장한다. `name`은 현재 프로젝트의 실제 플러그인 **절대 경로**로 교체한다. 플러그인이 상위 경로의 앱 코드를 직접 불러오므로 이 파일만 다른 위치로 옮기지 않는다.

   ```yaml
   - insert:
       - id: modu-router
         name: '/absolute/path/to/moa/integrations/dsh/plugin.ts'
   ```

2. 미리 빌드한 DeepSeek Harness 저장소에서 테스트용 환경으로 `pnpm dsh web --patch /absolute/path/to/cordis.yml`을 실행한다. 이 플러그인이 요구하는 서비스는 [tools](https://github.com/deepseek-ai/deepseek-harness/blob/5cbf6b8d614020bb10f4c1343b0f26c61a40767f/docs/subsystems/tools.md) 하나다.
3. DSH에 “modu_route 도구로 ‘서울에서 부산까지 아침 KTX 두 편만 찾아줘’를 분류해 줘”라고 요청한다. 모델이 도구를 호출할 때 입력과 예상 결과는 아래와 같다.

```json
{ "text": "서울에서 부산까지 아침 KTX 두 편만 찾아줘" }
```

```json
{ "intent": "train", "provider": "talktalk", "status": "suggestion", "contextCount": 0 }
```

## 선택형 플러그인의 범위와 한계

- `text`는 1~4,000자다. `history`에는 시간순으로 정렬한 사용자 발화 최대 8개를 선택해서 넣을 수 있다. 이 입력에서 추린 기억은 해당 도구 호출을 마치면 버린다. 날짜 표현은 호출 시점 기준이다.
- `suggestion`은 담당 서비스 제안, `clarify`는 정보 보완 필요, `local`은 개인 기억 관련 요청, `unsupported`는 통화 등 외부 실행 요청이다. 제안일 때만 서비스 ID를 출력한다. `contextCount`는 참고한 기억 개수다.
- 함수는 대화 원문과 기억 값을 결과에 넣지 않는다. 파일·브라우저·네트워크·인증 정보에 접근하지 않으며, 선택된 업체에 실제 요청을 보내지 않는다. DSH 자체와 연결된 모델은 입력을 기록하거나 외부로 전송할 수 있으므로 시험에는 합성 문장만 사용한다.
- 웹앱은 자동으로 규칙을 실행한다. DSH에서는 호스트가 이 도구를 호출했을 때 동작한다. 호스트의 모든 대화나 모델을 가로채지 않는다.
- `node --import tsx --test tests/dsh.test.ts`로 프로젝트 루트에서 모의 호스트의 등록과 호출 규격을 검증한다. 별도 DSH CLI와 실제 서비스의 응답은 검증 범위에 포함하지 않았다.

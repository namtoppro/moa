import type { Intent } from './types'

// Short everyday questions often describe a goal without naming the task. Map
// paraphrases to shared concepts, then compare their binary vectors with the
// examples below. All features stay local and contain no personal vocabulary.
const concepts = {
  numeral: /\d|[일이삼사오육칠팔구십]의|두수|세수/,
  arithmetic:
    /제곱(?!미터)|루트|곱[하해한은]|곱할|나누면|나눴|더하면|더한|빼면|뺀값|배수|분수|약수|배야|몇배/,
  each: /각자|인당|한명당|나눠|똑같이|공평하게|반반/,
  cost: /얼마|내야|낼까|부담|나올까|지불|몫|비용|금액/,
  language:
    /영문|영어|일본어|일어로|중국어|독어|일본말|한국말|우리말|스페인어|불어로|원어민|프랑스어|독일어|외국어/,
  wording:
    /표현|어떻게말|뭐라고|뭐라해|어떻게해|어떻게써|어떻게적|뭐라하|문장|한마디|옮겨|바꿔|풀어줘|무슨뜻|무슨말|말투/,
  greeting: /축하|위로|감사|사과|인사말|응원|초대장|연하장|청첩장|안부/,
  recipient: /친구|부모님|손님|선생님|직원|고객|동료|상사|팀장|에게|한테|드릴|전할/,
  prose: /글귀|글감|제목|슬로건|에세이|홍보글|소개글|보도자료|블로그|자연스럽게|정중하게|공손하게/,
  compose: /지어|만들|바꿔|고쳐|어떻게쓰|어떻게써|적어|골라|추천|부탁|보내고싶/,
  condense: /간결|압축|줄여|한눈에|추려|짧게|간단히|정리|뽑아|뽑을|남겨|꼽아/,
  keyPoints:
    /요점|중요한|주요내용|결론|줄거리|핵심|요지|키포인트|요체|(?:[한두세네1-9]|다섯)줄|한문장|줄이내/,
  document: /보고서|회의록|이글|아래글|이내용|문서|기사내용|녹취|원문|본문|대화내용|논문/,
  program:
    /스크립트|웹앱|앱개발|웹사이트|프론트엔드|백엔드|배열|문자열|반복문|데이터베이스|깃허브|깃헙|라이브러리|\b(?:api|json|git|npm|github|docker)\b/i,
  development:
    /구현|개발|예제|실행|오류|에러|자동화|동작|사용법|만들|설치|연동|연결|중복제거|정렬|호출|배포|빌드|써야|동작하지/,
  career: /이직|구직|공채|신입|경력직|경력기술서|전직|커리어|포트폴리오|퇴사|연봉협상/,
  prepare: /준비|어떻게|방법|요령|전략|대비|조언|경험|질문|고민|팁|도와|넣어|써야|적어야|실수/,
  civic:
    /행정복지센터|등본|초본|출생신고|운전면허|가족관계증명|근로장려금|실업급여|건강보험|바우처|공공임대|청년수당/,
  qualify: /조건|자격|신청|발급|대상|수급|방법|절차|어디|가능|기준|준비물|서류|받을|받으려/,
  move: /어떻게가|가는(?:길|법|방법)|가려면|이동|오는길|오려면|길안내|빠른길|갈아타|최단경로|타고가|뭐타|뭘타/,
  transit:
    /에서.{1,24}까지|공항|터미널|출퇴근|출근|퇴근|차없이|차로|걸어서|자가용|대중교통|자전거로|시내|공항철도|강남역/,
  getaway: /휴가|드라이브|피서|휴양|바람쐬|바람좀쐬|데이트|머리식히|주말에|떠나|떠날/,
  destination: /어디|갈까|장소|코스|근교|좋은곳|볼거리|추천할곳|다녀올|갈곳|볼만한곳/,
  event: /약속|수업|미팅|모임|행사|마감|업무|작업|출근|퇴근|공연|점심시간|캘린더/,
  availability:
    /시간대|시간을?잡|가능한시간|시간이?비[어는]|언제|끝나|겹치|겹쳐|빈시간|빈칸|조율|안겹|맞춰|시간을?정해/,
  weather:
    /날씨|기온|일기예보|체감온도|미세먼지|강수|황사|태풍|폭염|한파|폭우|소나기|대기질|장마|습도|(?:비[가도는]?|눈[이는]?)(?:(?:몇시|언제)(?:부터|까지|쯤)?)?(?:오|와|올|내리|내려|그쳐|그칠)|맑을까|더울까|추울까|쌀쌀|춥니|추워/,
  outdoor: /우산|옷차림|겉옷|긴팔|패딩|반팔|외투|바람막이/,
  planning: /오늘|내일|주말|아침|오후|저녁|챙겨|필요|입을까|가져가|나갈때/,
  shopping:
    /구매|살까|살지|살만한|가성비|최저가|직구|쇼핑|특가|가격비교|장바구니|핫딜|어디서사|사야할|구입/,
  product: /제품|상품|물건|브랜드|모델명|가전|무선청소기|냉장고|운동화|세탁기|이어폰|모니터|스피커/,
  comparison: /차이|비교|어느쪽|장단점|더나아|더좋아|뭐가나|뭘고|중에뭐|어떤게나|vs/i,
  device:
    /스마트폰|휴대폰|핸드폰|아이폰|갤럭시|태블릿|노트북|컴퓨터|맥북|아이패드|배터리|와이파이|블루투스|안드로이드|카메라|윈도우|\b(?:ios|pc|wifi|android|iphone)\b/i,
  computing:
    /인공지능|챗지피티|딥시크|생성형|머신러닝|클라우드|인터넷|앱설치|네트워크|운영체제|\b(?:ai|llm|gpt|chatgpt|gpu|cpu)\b/i,
  media:
    /영화|웹툰|음악|드라마|넷플릭스|콘서트|뮤지컬|유튜브|예능|노래|플레이리스트|애니메이션|시리즈|소설|게임|책추천/,
  leisure: /볼만한|볼까|정주행|읽을까|들을까|보기좋은|재밌는|재미있는/,
  food: /메뉴|요리|레시피|식단|반찬|아침밥|점심밥|저녁밥|야식|간식|냉장고에|먹을까|뭐먹|맛있게|해먹|만들어먹|뭐해먹|밥먹/,
  meal: /아침|점심|저녁|끼니|배고|식사|혼밥|집밥/,
  news: /뉴스|헤드라인|시사이슈|주요이슈|속보|근황|사회이슈|최근소식|오늘소식|국제정세|증시|경제동향|주식시장/,
  knowledge:
    /무엇|뭐야|뭔가요|뭔지|무슨뜻|개념|이유|원리|뜻이|유래|기원|역사|과학|상식|누구야|누가만들|왜|어째서|쉽게설명|어떻게생겼/,
}

// A short prototype can match a distinctive concept alone. Ambiguous concepts
// like 'number' or 'compare' need another independent signal. Extra words do
// not increase confidence just because they repeat.
type Concept = keyof typeof concepts
type Prototype<T> = readonly [T, ...Concept[]]
const taskExamples: Prototype<Exclude<Intent, 'memory' | 'action' | 'phone' | 'train' | 'general'>>[] = [
  ['translation', 'language', 'wording'],
  ['summary', 'document', 'condense', 'keyPoints'],
  ['writing', 'greeting', 'recipient', 'wording'],
  ['writing', 'prose', 'compose'],
  ['coding', 'program', 'development'],
  ['job', 'career', 'prepare'],
  ['benefit', 'civic', 'qualify'],
  ['transport', 'transit', 'move'],
  ['travel', 'getaway', 'destination'],
  ['schedule', 'event', 'availability'],
  ['math', 'numeral', 'arithmetic'],
  ['math', 'each', 'cost'],
]
const topicExamples = [
  ['날씨·환경', 'weather'],
  ['날씨·환경', 'outdoor', 'planning'],
  ['쇼핑·제품 비교', 'shopping'],
  ['쇼핑·제품 비교', 'device', 'comparison'],
  ['쇼핑·제품 비교', 'product', 'comparison', 'shopping'],
  ['IT·기기', 'device'],
  ['IT·기기', 'computing'],
  ['문화·콘텐츠', 'media'],
  ['문화·콘텐츠', 'media', 'leisure'],
  ['음식·요리', 'food'],
  ['음식·요리', 'meal', 'food'],
  ['뉴스·시사', 'news'],
  ['지식·상식', 'knowledge'],
] as const satisfies readonly Prototype<string>[]

const taskConcepts = new Set(taskExamples.flatMap(([, ...list]) => list))
const topicConcepts = new Set(topicExamples.flatMap(([, ...list]) => list))
function features(text: string, keys: Set<Concept>) {
  const vector = new Set<Concept>()
  // Focus on the question at the beginning or end, not a long pasted document.
  const excerpt = text.length <= 1024 ? text : text.slice(0, 512) + '|' + text.slice(-512)
  // Keep ASCII word boundaries ('GitHub API') while tolerating Korean spacing.
  const compact = excerpt.normalize('NFKC').replace(/(?<=[가-힣0-9])\s+(?=[가-힣0-9])/g, '')
  for (const key of keys) if (concepts[key].test(compact)) vector.add(key)
  return vector
}

function closest<T extends string>(vector: Set<Concept>, examples: readonly Prototype<T>[]) {
  let best: T | undefined
  let bestScore = 0
  for (const [label, ...profile] of examples) {
    const hits = profile.filter((concept) => vector.has(concept)).length
    if (hits * 3 < profile.length * 2) continue
    // Cosine similarity for binary vectors. The input length is the same for each candidate.
    const score = hits / Math.sqrt(profile.length)
    if (score > bestScore) {
      best = label
      bestScore = score
    }
  }
  return best
}

export function semanticIntent(text: string) {
  return closest(features(text, taskConcepts), taskExamples)
}

export function generalTopic(text: string): string {
  return closest(features(text, topicConcepts), topicExamples) ?? '일반 질문'
}

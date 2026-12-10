// n8n 워크플로우 JSON 빌더: n8n/code/*.js (Code 노드 소스)를 합쳐 n8n/workflow.json 을 만든다.
// 사용: node n8n/build-workflow.js
const fs = require('fs');
const path = require('path');

require('../server/env').loadEnv();
const HELPER = process.env.HELPER_URL || 'http://localhost:3000';
// 실제 메일함 수신(IMAP 트리거)은 영업 담당자 메일 계정(SMTP_USER·SMTP_PASS — Gmail 앱 비밀번호 하나로 IMAP도 씀)이 있을 때만 켠다.
// 계정이 없는데 켜 두면 워크플로우 게시(활성화)가 실패하므로 비활성 노드로 둔다.
const MAIL_ON = !!((process.env.SMTP_USER || '').trim() && (process.env.SMTP_PASS || '').trim());
const code = (f) => fs.readFileSync(path.join(__dirname, 'code', f), 'utf8');
let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

const codeNode = (name, file, pos) => ({
  id: uid(), name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos,
  parameters: { mode: 'runOnceForAllItems', jsCode: code(file) },
});
// 공유 비밀(헤더 X-Kolmar-Secret): n8n → 보조 서버 호출과 n8n 웹훅(실행·발송) 인증에 같이 쓴다.
// 값은 scripts/setup-n8n.js가 .env로 n8n 자격 증명을 만들어 넣는다 (워크플로우 JSON에는 들어가지 않음)
const SECRET_CRED = { httpHeaderAuth: { id: 'KolmaHelperKey01', name: '보조 서버·웹훅 공유 비밀 (Header Auth)' } };
const postNode = (name, url, body, pos, extra = {}) => ({
  id: uid(), name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: pos,
  parameters: { method: 'POST', url, authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json', jsonBody: body, options: extra.options || {} },
  credentials: SECRET_CRED,
  ...(extra.settings || {}),
});
// 영업 자동 알림은 실제 메일함(IMAP)으로 받은 메일에만, SMTP가 설정돼 있을 때 보낸다.
// 테스트 세트 실행(dataset·holdout·noise)은 false 쪽으로 가서 '테스트 실행 — 알림 생략'으로 기록된다 (12_sales_alert.js)
// SMTP 설정 여부는 실행할 때 n8n 환경변수로 본다 (CI 빌드는 SMTP_USER=ci 로 만들어 빌드 시점 값과 무관)
const SALES_ALERT_EXPR = "={{ $json.source === 'imap' && !!(($env.SMTP_USER || '').trim() && ($env.SMTP_PASS || '').trim()) }}";
const ifNode = (name, leftValue, operator, rightValue, pos) => ({
  id: uid(), name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position: pos,
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
      conditions: [{ id: uid(), leftValue, rightValue, operator }],
      combinator: 'and',
    },
    options: {},
  },
});
const sticky = (content, pos, width, height, color) => ({
  id: uid(), name: `메모 ${seq}`, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: pos,
  parameters: { content, width, height, color },
});

// ── 고객 구분 (n8n Data Table) ──
// kolmar_customers: 확인된 기존 고객 목록 (시드 + n8n 화면에서 영업이 추가 가능)
// kolmar_inquiry_history: 분석이 끝난 문의 이력 (재문의 판정 근거)
const CUSTOMER_TABLE = 'kolmar_customers';
const HISTORY_TABLE = 'kolmar_inquiry_history';
// 기존 고객 시드: 테스트 메일 본문에 콜마와의 과거 거래가 적힌 고객만 넣는다 (가상 데이터)
// 운영 3열 테이블(company·domain·note) 무중단 호환을 위해 프로젝트 코드는 note 앞 [PRJ-...] 태그로 저장한다
const SEED_CUSTOMERS = [
  { company: '가나다인터내셔널', domain: 'ganada-intl.example', note: '[PRJ-2026-014] 컬러립밤 샘플링 진행 이력 (F04 본문 근거)' },
  { company: '데일리포레', domain: 'dailyforet.example', note: '[PRJ-2025-089] 작년 멀티밤 개발 진행 이력 (F11 본문 근거)' },
];
const dt = (name, pos, parameters, extra = {}) => ({ id: uid(), name, type: 'n8n-nodes-base.dataTable', typeVersion: 1.1, position: pos, parameters, ...extra });
const byName = (table) => ({ __rl: true, mode: 'name', value: table });
const cols = (names) => ({ column: names.map((n) => ({ name: n, type: 'string' })) });
// 고객 목록은 AI 요청 구성(03) 앞에서 한 번 조회해 LLM 마스킹(03)과 고객 구분 판정(11)이 같은 목록을 쓴다
function customerPrepNodes([x, y]) {
  return [
    sticky('## ③-2 고객 목록 조회 (n8n Data Table)\n테이블이 없으면 만들고 (메일함 초기화 실행이면 **문의 이력 비우기**) 시드 반영 뒤 **확인된 고객 목록**을 읽는다.\nAI 요청 구성은 등록 고객사명을 모두 가려 LLM에 보내고(조회 실패 시 고정 2곳), 고객 구분 판정도 이 목록을 쓴다.', [x - 40, y - 220], 1020, 500, 6),
    dt('고객 테이블 준비', [x, y], { resource: 'table', operation: 'create', tableName: CUSTOMER_TABLE, columns: cols(['company', 'domain', 'note']), options: { createIfNotExists: true } }, { executeOnce: true }),
    dt('이력 테이블 준비', [x + 200, y], { resource: 'table', operation: 'create', tableName: HISTORY_TABLE,
      columns: cols(['mailId', 'receivedAt', 'company', 'email', 'domain', 'inquiryType', 'customerStatus']), options: { createIfNotExists: true } }, { executeOnce: true }),
    // 웹 메일함 전체 초기화(POST /api/run reset:true)면 문의 이력 행을 모두 지운다 — 이력 조회(⑦-2)보다 앞이라 이번 실행부터 빈 이력으로 판정.
    // 고객 목록(kolmar_customers)은 지우지 않는다. 삭제가 실패하면 실행을 멈춘다(Error Trigger가 오류 기록·운영 알림) — 이력이 남은 채 '초기화'되면 재문의 표시가 틀리므로
    ifNode('문의 이력 초기화?', "={{ $('웹훅 (대시보드 실행)').isExecuted && ($('웹훅 (대시보드 실행)').first().json.body || {}).reset === true }}",
      { type: 'boolean', operation: 'true', singleValue: true }, '', [x + 300, y + 160]),
    dt('문의 이력 비우기', [x + 500, y + 160], { resource: 'row', operation: 'deleteRows', dataTableId: byName(HISTORY_TABLE), matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'id', condition: 'gte', keyValue: '={{ 0 }}' }] }, options: {} }, { executeOnce: true, alwaysOutputData: true }),
    { id: uid(), name: '기존 고객 목록 (시드)', type: 'n8n-nodes-base.code', typeVersion: 2, position: [x + 400, y],
      parameters: { mode: 'runOnceForAllItems', jsCode: `// 확인된 기존 고객 시드 (가상). 매 실행 upsert — n8n 화면에서 추가한 고객은 그대로 유지된다\nreturn ${JSON.stringify(SEED_CUSTOMERS, null, 2)}.map((json) => ({ json }));` } },
    dt('시드 반영', [x + 600, y], { resource: 'row', operation: 'upsert', dataTableId: byName(CUSTOMER_TABLE), matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'company', condition: 'eq', keyValue: '={{ $json.company }}' }] },
      columns: { mappingMode: 'defineBelow', value: { company: '={{ $json.company }}', domain: '={{ $json.domain }}', note: '={{ $json.note }}' }, matchingColumns: [], schema: [] }, options: {} }),
    dt('고객 목록 조회', [x + 800, y], { resource: 'row', operation: 'get', dataTableId: byName(CUSTOMER_TABLE), returnAll: true },
      { executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput' }),
  ];
}
function customerNodes([x, y]) {
  return [
    sticky('## ⑦-2 고객 구분 (n8n Data Table)\n③-2에서 읽은 고객 목록과 문의 이력을 보고 **기존 고객 / 재문의 / 신규 고객 후보 / 확인 필요** 표시.\n신호등·담당자는 바꾸지 않음.', [x + 960, y - 400], 420, 640, 6),
    dt('문의 이력 조회', [x + 1000, y], { resource: 'row', operation: 'get', dataTableId: byName(HISTORY_TABLE), returnAll: true },
      { executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput' }),
    codeNode('고객 구분 판정', '11_customer.js', [x + 1200, y]),
    dt('문의 이력 기록', [x + 1200, y - 200], { resource: 'row', operation: 'upsert', dataTableId: byName(HISTORY_TABLE), matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'mailId', condition: 'eq', keyValue: '={{ $json.historyRow.mailId }}' }] },
      columns: { mappingMode: 'defineBelow', matchingColumns: [], schema: [],
        value: Object.fromEntries(['mailId', 'receivedAt', 'company', 'email', 'domain', 'inquiryType', 'customerStatus'].map((k) => [k, `={{ $json.historyRow.${k} }}`])) },
      options: {} }, { onError: 'continueRegularOutput' }),
  ];
}

// 빌드 번호: Code 노드 원본과 빌더 자체의 해시. start.js 가 n8n이 이 버전을 실행 중인지 확인하는 데 쓴다.
const BUILD = require('crypto').createHash('sha1')
  .update(fs.readdirSync(path.join(__dirname, 'code')).sort().map((f) => f + code(f)).join('') + fs.readFileSync(__filename, 'utf8'))
  .digest('hex').slice(0, 12);

const nodes = [
  sticky('## ① 메일 수신\n대시보드의 **분석 실행** 버튼(웹훅) 또는 **수동 실행**으로 시작.\n메일함 시뮬레이터(보조 서버)에서 수신 메일을 가져온다.', [-60, 160], 520, 520, 7),
  sticky('## ② 1차 정제\n수신일시 KST 변환, **빈 메일·중복 메일 제거** (규칙 기반).\n제외된 메일은 위쪽 경로로 기록만 남긴다.', [480, 160], 520, 520, 6),
  sticky('## ③ 첨부 스캔 · ④ AI 분석\n파일 시그니처·암호화 플래그로 첨부 상태 판정 → OpenAI 구조화 출력으로 문의유형·추출값 15개·3줄 요약·번역.\n키가 없으면 **규칙 기반 대체 분석**.', [1020, 160], 1240, 700, 4),
  sticky('## ⑤ 신호등 판정 · ⑥ 초안 · ⑦ 알림\n🔴 첨부 손상·잠금 → 재전송 요청 초안\n🟡 필수값·첨부 누락 → 정보 확인 요청 초안\n🟢 정상 → 담당자 요약 메일 (영업 승인 후 전달, 자동 전달 없음)\n🟡🔴 고객 회신 초안 → 임시보관함, 영업이 확인 후 직접 발송\n우선순위 = 요구일자 D-day + 긴급 표현', [2280, 160], 1320, 700, 5),
  sticky('## ⑨ 영업 자동 알림 (분석 직후)\n🟢🟡🔴 세 색 모두 영업 담당자에게 **자동 메일**: 신호등·문의유형·사유·3줄 요약·우선순위·웹 메일함 링크.\n**실제 메일함(IMAP) 수신 메일만** 보낸다 — 테스트 세트 실행이나 SMTP가 없으면 보내지 않고 **미발송**(사유)으로 기록.\n제형·용기 담당자 전달과 고객 회신은 영업 승인 후에만.', [4200, 160], 1000, 700, 3),

  // ⓪ 실제 메일함 수신: 영업 담당자 Gmail 받은편지함에 새 메일이 오면 자동 시작 (읽음 처리해 중복 수신 방지)
  sticky('## ⓪ 실제 메일함 수신 (Gmail IMAP)\n영업 담당자 받은편지함에 **새 메일이 도착하면 자동 시작**.\n첨부까지 받아 보조 서버가 같은 형식으로 변환 → 이후 분석은 동일.\n처리한 메일은 읽음으로 표시.', [-60, -420], 820, 360, 4),
  { id: uid(), name: '메일 도착 (Gmail IMAP)', type: 'n8n-nodes-base.emailReadImap', typeVersion: 2.2, position: [0, -200], disabled: !MAIL_ON,
    parameters: { mailbox: 'INBOX', postProcessAction: 'read', format: 'resolved', dataPropertyAttachmentsPrefixName: 'attachment_', options: {} },
    credentials: { imap: { id: 'KolmaImap01', name: '영업 메일함 IMAP' } } },
  codeNode('수신 메일 변환 (IMAP)', '00_imap_mail.js', [260, -200]),
  postNode('수신 메일 등록 (보조 서버)', `${HELPER}/api/inbox/ingest`, '={{ JSON.stringify($json) }}', [520, -200]),
  { id: uid(), name: '수동 실행', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 340], parameters: {} },
  { id: uid(), name: '웹훅 (대시보드 실행)', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 520], webhookId: 'b7c1f0de-1a2b-4c3d-9e8f-0123456789ab',
    parameters: { httpMethod: 'POST', path: 'kolmar-inquiry-run', authentication: 'headerAuth', responseMode: 'onReceived', options: {} }, credentials: SECRET_CRED },
  postNode('메일 수신 (메일함 조회)', `${HELPER}/api/inbox/fetch`,
    "={{ JSON.stringify({ noise: !!($json.body && $json.body.noise), trigger: $json.body ? 'webhook' : 'manual', executionId: $execution.id }) }}",
    [260, 430]),
  codeNode('1차 정제', '01_cleanse.js', [560, 430]),
  ifNode('정제 제외 대상?', '={{ $json.cleanse.status }}', { type: 'string', operation: 'notEquals' }, '통과', [800, 430]),
  codeNode('제외 기록', '09_excluded.js', [1060, 260]),
  postNode('제외 결과 저장', `${HELPER}/api/results`, '={{ JSON.stringify($json) }}', [1300, 260]),

  codeNode('첨부 스캔', '02_attachment_scan.js', [1060, 560]),
  ...customerPrepNodes([1060, -60]),
  codeNode('AI 요청 구성', '03_build_ai_request.js', [1300, 560]),
  ifNode('OpenAI 키 설정됨?', '={{ $json.llm.enabled }}', { type: 'boolean', operation: 'true', singleValue: true }, '', [1540, 560]),
  {
    ...postNode('OpenAI 분석', '={{ $json.openaiUrl }}', '={{ JSON.stringify($json.openaiRequest) }}', [1800, 460], {
      options: { timeout: 180000, batching: { batch: { batchSize: 4, batchInterval: 300 } } },
    }),
    retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, onError: 'continueRegularOutput',
  },
  codeNode('AI 응답 파싱', '04_parse_ai.js', [2040, 460]),
  codeNode('대체 분석 (규칙 기반)', '05_mock_analyze.js', [1920, 700]),

  codeNode('신호등·우선순위 판정', '06_judge.js', [2340, 560]),
  codeNode('초안 생성', '07_drafts.js', [2580, 560]),
  // ⑦-2 고객 구분: ③-2에서 읽은 고객 목록 + 문의 이력으로 신규/기존 고객 판정 → 알림에 표시
  ...customerNodes([2820, 560]),
  codeNode('담당자 알림 생성', '08_notify.js', [4260, 560]),
  // ⑨ 영업 자동 알림: 분석 직후 세 색 모두 영업 담당자에게 (받는 주소는 .env SALES_STAFF_EMAIL, 없으면 SMTP_USER)
  ifNode('영업 알림 발송 가능?', SALES_ALERT_EXPR, { type: 'boolean', operation: 'true', singleValue: true }, '', [4480, 560]),
  { id: uid(), name: '영업 자동 알림 (SMTP)', type: 'n8n-nodes-base.emailSend', typeVersion: 2.1, position: [4700, 440],
    parameters: {
      fromEmail: "={{ '\"콜마 문의 자동 분석\" <' + ($env.SMTP_USER || '').trim() + '>' }}",
      toEmail: "={{ ($env.SALES_STAFF_EMAIL || $env.SMTP_USER || '').trim() }}",
      subject: '={{ $json.salesAlert.subject }}', emailFormat: 'html', html: '={{ $json.salesAlert.html }}',
      options: { appendAttribution: false },
    },
    credentials: { smtp: { id: 'KolmaSmtp01', name: '알림 발송 SMTP' } },
    onError: 'continueRegularOutput' },
  codeNode('영업 알림 결과 기록', '12_sales_alert.js', [4920, 560]),
  postNode('결과 저장 (영업 검토 대기)', `${HELPER}/api/results`, '={{ JSON.stringify($json) }}', [5140, 560]),
  codeNode('실행 완료 집계', '10_complete.js', [5380, 560]),
  // 버전 확인용 웹훅: GET /webhook/kolmar-inquiry-version → {"build":"<빌드 번호>"}
  { id: uid(), name: '버전 확인 (웹훅)', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 900], webhookId: 'c2d4e6f8-1a2b-4c3d-9e8f-abcdefabcdef',
    parameters: { httpMethod: 'GET', path: 'kolmar-inquiry-version', responseMode: 'responseNode', options: {} } },
  { id: uid(), name: '버전 응답', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: [260, 900],
    parameters: { respondWith: 'json', responseBody: JSON.stringify({ build: BUILD }), options: {} } },
  postNode('실행 완료 통보', `${HELPER}/api/run/complete`, '={{ JSON.stringify($json) }}', [5620, 560]),

  // ⑩ 실패 처리: 이 워크플로우의 실행(IMAP·웹훅)이 실패하면 n8n이 같은 워크플로우의 Error Trigger를 실행한다
  //    → 보조 서버가 오류를 기록하고 운영 담당(OPS_EMAIL)에게 알린다. IMAP으로 받은 메일은 수신 즉시 보조 서버에 남아 있다.
  sticky('## ⑩ 실패 처리\n실행이 실패하면 **오류 기록 + 운영 담당 알림** (OPS_EMAIL, 없으면 영업 담당자).\nIMAP으로 받은 메일은 수신 즉시 보조 서버에 기록되어 사라지지 않는다.', [940, 1040], 620, 300, 2),
  { id: uid(), name: '실행 실패 감지 (Error Trigger)', type: 'n8n-nodes-base.errorTrigger', typeVersion: 1, position: [1000, 1160], parameters: {} },
  postNode('실행 실패 기록 (보조 서버)', `${HELPER}/api/run/error`, '={{ JSON.stringify($json) }}', [1260, 1160]),

  // ⑧ 실제 메일 발송: 영업 담당자가 메일함에서 [승인·전달]을 누르면 보조 서버가 이 웹훅을 부른다 (자동 발송 없음)
  sticky('## ⑧ 담당자 메일 발송\n영업 담당자 **승인 후에만** 보조 서버가 호출 (공유 비밀 헤더 없으면 403).\n수신자 허용목록은 보조 서버가 먼저 검사. 고객 원본 첨부를 실제 파일로 붙여 SMTP로 발송하고 결과(messageId·오류)를 돌려준다.', [-60, 1040], 980, 300, 3),
  { id: uid(), name: '발송 요청 (웹훅)', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 1160], webhookId: 'd3e5f7a9-2b4c-4d6e-8f01-23456789abcd',
    parameters: { httpMethod: 'POST', path: 'kolmar-send', authentication: 'headerAuth', responseMode: 'responseNode', options: {} }, credentials: SECRET_CRED },
  codeNode('발송 첨부 변환', '13_send_attach.js', [220, 1160]),
  { id: uid(), name: '담당자 메일 발송 (SMTP)', type: 'n8n-nodes-base.emailSend', typeVersion: 2.1, position: [440, 1160],
    parameters: {
      fromEmail: '={{ $json.body.from }}', toEmail: '={{ $json.body.to }}', subject: '={{ $json.body.subject }}',
      emailFormat: 'html', html: '={{ $json.body.html }}',
      options: { ccEmail: '={{ $json.body.cc || "" }}', fileAttachments: '={{ $json.attachNames }}', appendAttribution: false },
    },
    credentials: { smtp: { id: 'KolmaSmtp01', name: '알림 발송 SMTP' } },
    onError: 'continueRegularOutput' },
  { id: uid(), name: '발송 결과 응답', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: [660, 1160],
    parameters: { respondWith: 'json', options: {},
      responseBody: '={{ JSON.stringify({ ok: !$json.error && !!$json.messageId, messageId: $json.messageId || "", accepted: $json.accepted || [], rejected: $json.rejected || [], error: $json.error ? ($json.error.message || JSON.stringify($json.error)) : "" }) }}' } },
];

// OpenAI 인증: n8n 자격 증명(Header Auth)을 참조 — 키는 n8n DB에 암호화 저장되고 워크플로우 JSON에는 들어가지 않는다.
// 자격 증명은 scripts/setup-n8n.js 가 .env 의 OPENAI_API_KEY 로 생성한다.
const ai = nodes.find((n) => n.name === 'OpenAI 분석');
ai.parameters.authentication = 'genericCredentialType';
ai.parameters.genericAuthType = 'httpHeaderAuth';
ai.credentials = { httpHeaderAuth: { id: 'KolmaOpenAIKey01', name: 'OpenAI API 키 (Header Auth)' } };

const link = (...names) => names.map((n) => ({ node: n, type: 'main', index: 0 }));
const connections = {
  '메일 도착 (Gmail IMAP)': { main: [link('수신 메일 변환 (IMAP)')] },
  '수신 메일 변환 (IMAP)': { main: [link('수신 메일 등록 (보조 서버)')] },
  '수신 메일 등록 (보조 서버)': { main: [link('1차 정제')] },
  '수동 실행': { main: [link('메일 수신 (메일함 조회)')] },
  '웹훅 (대시보드 실행)': { main: [link('메일 수신 (메일함 조회)')] },
  '메일 수신 (메일함 조회)': { main: [link('1차 정제')] },
  '1차 정제': { main: [link('정제 제외 대상?')] },
  '정제 제외 대상?': { main: [link('제외 기록'), link('첨부 스캔')] }, // true=제외, false=통과
  '제외 기록': { main: [link('제외 결과 저장')] },
  '첨부 스캔': { main: [link('고객 테이블 준비')] },
  '고객 테이블 준비': { main: [link('이력 테이블 준비')] },
  '이력 테이블 준비': { main: [link('문의 이력 초기화?')] },
  '문의 이력 초기화?': { main: [link('문의 이력 비우기'), link('기존 고객 목록 (시드)')] }, // true=reset 실행, false=그대로
  '문의 이력 비우기': { main: [link('기존 고객 목록 (시드)')] },
  '기존 고객 목록 (시드)': { main: [link('시드 반영')] },
  '시드 반영': { main: [link('고객 목록 조회')] },
  '고객 목록 조회': { main: [link('AI 요청 구성')] }, // AI 요청 구성은 메일을 '첨부 스캔'에서 다시 읽는다
  'AI 요청 구성': { main: [link('OpenAI 키 설정됨?')] },
  'OpenAI 키 설정됨?': { main: [link('OpenAI 분석'), link('대체 분석 (규칙 기반)')] },
  'OpenAI 분석': { main: [link('AI 응답 파싱')] },
  'AI 응답 파싱': { main: [link('신호등·우선순위 판정')] },
  '대체 분석 (규칙 기반)': { main: [link('신호등·우선순위 판정')] },
  '신호등·우선순위 판정': { main: [link('초안 생성')] },
  '초안 생성': { main: [link('문의 이력 조회')] },
  '담당자 알림 생성': { main: [link('영업 알림 발송 가능?')] },
  '영업 알림 발송 가능?': { main: [link('영업 자동 알림 (SMTP)'), link('영업 알림 결과 기록')] }, // true=발송, false=미발송 기록
  '영업 자동 알림 (SMTP)': { main: [link('영업 알림 결과 기록')] },
  '영업 알림 결과 기록': { main: [link('결과 저장 (영업 검토 대기)')] },
  '실행 실패 감지 (Error Trigger)': { main: [link('실행 실패 기록 (보조 서버)')] },
  '문의 이력 조회': { main: [link('고객 구분 판정')] },
  '고객 구분 판정': { main: [link('문의 이력 기록', '담당자 알림 생성')] },
  '결과 저장 (영업 검토 대기)': { main: [link('실행 완료 집계')] },
  '실행 완료 집계': { main: [link('실행 완료 통보')] },
  '버전 확인 (웹훅)': { main: [link('버전 응답')] },
  '발송 요청 (웹훅)': { main: [link('발송 첨부 변환')] },
  '발송 첨부 변환': { main: [link('담당자 메일 발송 (SMTP)')] },
  '담당자 메일 발송 (SMTP)': { main: [link('발송 결과 응답')] },
};

const workflow = {
  id: 'KolmaInquiryAI01',
  name: '고객 문의 메일 자동 분석 (제형 개발·용기 소싱)',
  active: false,
  nodes,
  connections,
  settings: { executionOrder: 'v1', saveManualExecutions: true },
  pinData: {},
  meta: { templateCredsSetupCompleted: true, build: BUILD },
  tags: [],
};

const out = path.join(__dirname, 'workflow.json');
fs.writeFileSync(out, JSON.stringify(workflow, null, 2), 'utf8');
fs.writeFileSync(path.join(__dirname, 'build-id.txt'), BUILD);
console.log('워크플로우 생성:', path.relative(process.cwd(), out), `(노드 ${nodes.length}개, 빌드 ${BUILD})`);

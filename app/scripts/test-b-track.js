// 트랙 B 자동 확인 (n8n·SMTP 없이): 수신자 허용목록·보조 서버 인증·공유 비밀·미발송 기록·영업 자동 알림·실시간 중복·xlsx 발송 시각
// 사용: node scripts/test-b-track.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const policy = require('../server/mail-policy');
const { loadInbox } = require('../server/mailbox');
const CODE = path.join(__dirname, '..', 'n8n', 'code');

function runNode(file, items, ctx = {}) {
  const src = fs.readFileSync(path.join(CODE, file), 'utf8');
  const $ = (name) => ({ all: () => ctx[name] || [], itemMatching: (i) => (ctx[name] || [])[i] });
  return new Function('$input', '$', '$execution', `return (function(){${src}\n})();`)({ all: () => items }, $, { id: 'test' });
}
const env = { SMTP_USER: 'bot@kolmar-mail.test', SMTP_PASS: 'abcd efgh', SALES_STAFF_EMAIL: 'sales@kolmar-test.example', SEND_ALLOWLIST: '@partner.example, buyer@gmail.example' };

// ① 수신자 허용목록: 사내 주소·목록 주소·목록 도메인만 통과, 하나라도 밖이면 그 주소를 돌려준다(호출한 쪽이 전체 중단)
assert.deepStrictEqual(policy.blockedRecipients(['sales@kolmar-test.example', 'BOT@kolmar-mail.test', 'a@partner.example', 'buyer@gmail.example'], env), []);
assert.deepStrictEqual(policy.blockedRecipients(['a@partner.example', 'stranger@gmail.example'], env), ['stranger@gmail.example']);
assert.deepStrictEqual(policy.blockedRecipients(['x@sub.partner.example'], env), ['x@sub.partner.example'], '하위 도메인은 따로 적어야 한다');
assert.deepStrictEqual(policy.blockedRecipients(['someone@gmail.example'], {}), ['someone@gmail.example'], '설정이 없으면 외부 주소는 모두 막는다');
assert.strictEqual(policy.blockedRecipients(['evil@x.example,a@partner.example', 'a@partner.example>, <evil@x.example'], env).length, 2, '주소 하나가 아니면 막는다');

// ② 공유 비밀: WEBHOOK_SECRET 우선, 없으면 .env 비밀값에서 만든 값(고정값 아님), 비밀값이 하나도 없으면 개발용
assert.strictEqual(policy.webhookSecret({ WEBHOOK_SECRET: ' s3 ' }), 's3');
const derived = policy.webhookSecret(env);
assert.ok(derived !== 'kolmar-dev-secret' && derived === policy.webhookSecret({ ...env, SMTP_PASS: 'abcdefgh' }), 'SMTP_PASS 공백은 무시하고 같은 값');
assert.notStrictEqual(derived, policy.webhookSecret({ ...env, SMTP_PASS: 'other' }));
assert.strictEqual(policy.webhookSecret({}), 'kolmar-dev-secret');

// ③ 보조 서버 인증: HELPER_AUTH가 없으면 열림, 있으면 Basic 또는 공유 비밀 헤더만 통과
const authEnv = { ...env, HELPER_AUTH: 'kolmar:pw1' };
const basic = (s) => ({ authorization: `Basic ${Buffer.from(s).toString('base64')}` });
assert.strictEqual(policy.authorized({}, env), true);
assert.strictEqual(policy.authorized({}, authEnv), false);
assert.strictEqual(policy.authorized(basic('kolmar:pw1'), authEnv), true);
assert.strictEqual(policy.authorized(basic('kolmar:wrong'), authEnv), false);
assert.strictEqual(policy.authorized({ 'x-kolmar-secret': policy.webhookSecret(authEnv) }, authEnv), true);
assert.strictEqual(policy.authorized({ 'x-kolmar-secret': 'kolmar-dev-secret' }, authEnv), false, '공개된 개발용 값으로는 못 들어온다');

// ④ 발송 결과 기록: 실제로 보낸 경우에만 deliveredAt, 나머지는 미발송(사유)
const sim = policy.deliveryOf({ skipped: 'SMTP 미설정' }, '영업 담당자 승인 후 전송', '2026-12-10T00:00:00Z');
assert.deepStrictEqual([sim.delivered, sim.deliveredAt, sim.notSentReason], [false, null, 'SMTP 미설정']);
assert.match(sim.delivery, /미발송\(SMTP 미설정\)/);
const blocked = policy.deliveryOf({ ok: false, blocked: ['x@y.example'] }, '');
assert.match(blocked.delivery, /허용목록 밖 수신자 x@y\.example — 발송 전체 중단/);
const ok = policy.deliveryOf({ ok: true, accepted: ['a@b.c'] }, '', '2026-12-10T00:00:00Z');
assert.deepStrictEqual([ok.delivered, ok.deliveredAt, ok.notSentReason], [true, '2026-12-10T00:00:00Z', '']);

(async () => {
  // ⑤ 실시간 중복 (IMAP 한 통씩): 보조 서버가 넘긴 prior와 같은 메일은 중복, 같은 ID(같은 메일 재분석)는 아님, prior는 결과에 남지 않음
  const [f01] = await loadInbox();
  const one = (prior) => runNode('01_cleanse.js', [{ json: { ...f01, id: 'M2', prior } }])[0].json;
  const prev = { id: 'M1', receivedAt: '2026-11-09 10:14', from: f01.from, subject: f01.subject, body: f01.body, attachments: f01.attachments.map(({ name, size }) => ({ name, size })) };
  const dup = one([prev]);
  assert.strictEqual(dup.cleanse.status, '중복 메일');
  assert.strictEqual(dup.cleanse.duplicateOf, 'M1');
  assert.ok(!('prior' in dup), 'prior는 결과에 저장하지 않는다');
  assert.strictEqual(one([{ ...prev, id: 'M2' }]).cleanse.status, '통과', '같은 ID는 자기 자신');
  assert.strictEqual(one([{ ...prev, body: '다른 본문' }]).cleanse.status, '통과');
  assert.strictEqual(one(undefined).cleanse.status, '통과');
  assert.strictEqual(runNode('01_cleanse.js', [{ json: { ...f01, id: 'M3', ownMail: true } }]).length, 0, '발송 계정이 보낸 알림 메일은 분석하지 않는다');
  assert.strictEqual(runNode('01_cleanse.js', [{ json: { ...f01, id: 'M1', alreadyProcessed: true } }]).length, 0, '이미 처리한 Message-ID 재수신은 분석·알림하지 않는다');

  // ⑥ 영업 자동 알림: 세 색 모두 salesAlert를 만들고, 만든 단계에서는 미발송(delivered=false, deliveredAt=null)
  let items = (await loadInbox()).map((m) => ({ json: { ...m, llm: { enabled: false }, publicBase: 'https://mail.example.test' } }));
  for (const f of ['01_cleanse.js', '02_attachment_scan.js', '03_build_ai_request.js', '05_mock_analyze.js', '06_judge.js', '07_drafts.js']) {
    items = (f.startsWith('03') ? runNode(f, [], { '첨부 스캔': items }) : runNode(f, items)).filter((i) => !i.json.cleanse || i.json.cleanse.status === '통과');
  }
  items = runNode('11_customer.js', [], { '초안 생성': items, '고객 목록 조회': [], '문의 이력 조회': [] });
  const notified = runNode('08_notify.js', items);
  const colors = new Set(notified.map((i) => i.json.judgement.signal));
  assert.deepStrictEqual([...colors].sort(), ['노랑', '빨강', '초록']);
  const sigCounts = notified.reduce((a, { json: m }) => ((a[m.judgement.signal] = (a[m.judgement.signal] || 0) + 1), a), {});
  assert.deepStrictEqual(sigCounts, { 초록: 11, 노랑: 6, 빨강: 3 }, `신호등 분포 불일치: ${JSON.stringify(sigCounts)}`);
  for (const { json: m } of notified) {
    // 신호등 ↔ 행동 1:1 일관성: 초록=전달 승인(담당자 전달 요약), 노랑·빨강=고객 회신
    if (m.judgement.signal === '초록') {
      assert.strictEqual(m.draft.kind, '담당자 전달 요약', `${m.id} 초록 초안 불일치`);
      assert.strictEqual(m.review.type, '전달 승인', `${m.id} 초록 review.type 불일치`);
      assert.strictEqual(m.notification.sentAt, null, `${m.id} 초록은 승인 전 미전달`);
    } else {
      assert.strictEqual(m.review.type, '고객 회신', `${m.id} ${m.judgement.signal} review.type 불일치`);
      assert.strictEqual(m.draft.kind, m.judgement.signal === '노랑' ? '고객사 정보 확인 요청' : '고객사 첨부 재전송 요청', `${m.id} 초안 불일치`);
    }
    const a = m.salesAlert;
    assert.ok(a && a.to[0].id === 'S01' && /kolmar-test\.example$/.test(a.to[0].email), `${m.id} 영업 알림 받는 사람은 가상 주소(실주소는 .env)`);
    assert.ok(a.subject.includes(m.judgement.signal) && a.subject.includes(m.judgement.priority.level), `${m.id} 제목에 신호등·우선순위`);
    for (const s of m.summary) assert.ok(a.html.includes(s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')), `${m.id} 3줄 요약`);
    assert.ok(a.html.includes(`https://mail.example.test/#S01/inbox/${m.id}`), `${m.id} 웹 메일함 링크`);
    assert.ok(!(m.attachments || []).length || a.html.includes('https://mail.example.test/api/attachment/'), `${m.id} 첨부는 절대 링크`);
    assert.deepStrictEqual([a.delivered, a.deliveredAt, m.notification.delivered, m.notification.deliveredAt], [false, null, false, null]);
  }
  assert.ok(!fs.readFileSync(path.join(CODE, '08_notify.js'), 'utf8').includes('gmail.com'), '08_notify.js에 실제 gmail 주소가 없다');

  // ⑦-0 '영업 알림 발송 가능?' 조건: 실제 메일함(IMAP) 수신 메일 + SMTP 설정일 때만 true(SMTP 발송). 테스트 세트(dataset·holdout·noise)는 SMTP가 있어도 false
  const wf = require('../n8n/workflow.json');
  const expr = (name) => wf.nodes.find((n) => n.name === name).parameters.conditions.conditions[0].leftValue.replace(/^=\{\{([\s\S]*)\}\}$/, '$1');
  const salesIf = new Function('$json', '$env', `return (${expr('영업 알림 발송 가능?')});`);
  for (const source of ['dataset', 'holdout', 'noise', undefined]) assert.strictEqual(salesIf({ source }, env), false, `테스트 세트(${source})는 영업 알림을 보내지 않는다`);
  assert.strictEqual(salesIf({ source: 'imap' }, env), true, 'IMAP 수신 메일은 SMTP가 있으면 영업 알림을 보낸다');
  assert.strictEqual(salesIf({ source: 'imap' }, {}), false, 'IMAP이어도 SMTP가 없으면 보내지 않는다');
  assert.deepStrictEqual(wf.connections['영업 알림 발송 가능?'].main.map((b) => b.map((l) => l.node)), [['영업 자동 알림 (SMTP)'], ['영업 알림 결과 기록']], 'true=SMTP 발송, false=미발송 기록');

  // ⑦ 영업 알림 결과 기록: 테스트 세트(false 쪽) → 미발송(테스트 실행 — 알림 생략), IMAP인데 SMTP 미설정 → 미발송(SMTP 미설정),
  //    발송 성공 → deliveredAt, 발송 실패 → 미발송(발송 실패)
  const rec = (input, src = notified) => runNode('12_sales_alert.js', input, { '담당자 알림 생성': src });
  const none = rec(notified);
  assert.ok(none.every((i) => i.json.salesAlert.delivered === false && i.json.salesAlert.deliveredAt === null && i.json.salesAlert.notSentReason === '테스트 실행 — 알림 생략'
    && /미발송\(테스트 실행 — 알림 생략\)/.test(i.json.salesAlert.delivery)), '테스트 세트 실행은 salesAlert를 남기되 미발송(사유)');
  assert.ok(none.every((i) => !('html' in i.json.salesAlert)), '알림 html은 결과에 다시 저장하지 않는다');
  assert.ok(none.filter((i) => i.json.review.type === '고객 회신').every((i) => i.json.notification.delivered === false && i.json.notification.notSentReason === '테스트 실행 — 알림 생략'), '노랑·빨강 검토 요청도 미발송(테스트 실행)');
  const imapNotified = notified.map((i) => ({ json: { ...i.json, source: 'imap' } }));
  assert.ok(rec(imapNotified, imapNotified).every((i) => /미발송\(SMTP 미설정\)/.test(i.json.salesAlert.delivery)), 'IMAP 수신인데 SMTP가 없으면 SMTP 미설정');
  const sent = rec(imapNotified.map((_, i) => ({ json: i === 0 ? { error: 'Connection refused' } : { messageId: `<m${i}@x>`, accepted: ['sales@kolmar-test.example'] } })), imapNotified);
  assert.match(sent[0].json.salesAlert.delivery, /미발송\(발송 실패: Connection refused\)/);
  assert.ok(sent.slice(1).every((i) => i.json.salesAlert.delivered && i.json.salesAlert.deliveredAt && !i.json.salesAlert.notSentReason), 'IMAP 수신 메일은 여전히 실제 발송 기록');
  const yr = sent.find((i, k) => k > 0 && i.json.review.type === '고객 회신');
  assert.ok(yr.json.notification.delivered && yr.json.notification.deliveredAt === yr.json.salesAlert.deliveredAt, '노랑·빨강 검토 요청은 영업 알림과 같은 발송 결과');

  // ⑧ xlsx: 발송 시각 칸은 실제 발송 시각만, 미발송은 '미발송(사유)'
  const report = require('../server/report');
  const { wb } = await report.buildWorkbook({ run: {}, results: none.map((i) => i.json) });
  const log = wb.getWorksheet('알림 발송 로그');
  const times = []; log.eachRow((row, n) => { if (n > 1) times.push(String(row.getCell(5).value)); });
  assert.ok(times.length >= 20 && times.every((t) => /^미발송|^미전달/.test(t)), `발송 시각에 미발송 건의 시각이 없다: ${times.slice(0, 3)}`);
  const res = wb.getWorksheet('결과');
  const col = res.getRow(1).values.indexOf('영업 자동 알림 발송 시각');
  assert.ok(col > 0 && res.getRow(2).getCell(col).value === '미발송(테스트 실행 — 알림 생략)', 'xlsx에도 테스트 실행 미발송 사유');

  // ⑨ 알림 링크 기준 주소 우선순위: 실제 환경변수 > .env > .env.defaults(https만) > 코드 기본값(파일 없으면 지금과 같음)
  const { loadEnv } = require('../server/env');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kolma-env-'));
  const envF = path.join(dir, '.env'); const defF = path.join(dir, '.env.defaults');
  const saved = process.env.PUBLIC_BASE_URL;
  const resolve = ({ real, env, def }) => {
    if (real === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = real;
    for (const [f, v] of [[envF, env], [defF, def]]) { if (v === undefined) { if (fs.existsSync(f)) fs.unlinkSync(f); } else fs.writeFileSync(f, v); }
    loadEnv(envF, defF);
    return process.env.PUBLIC_BASE_URL;
  };
  try {
    assert.strictEqual(resolve({}), undefined, '두 파일이 없으면 지금처럼 비어 있음(server.js가 localhost 사용)');
    assert.strictEqual(resolve({ def: 'PUBLIC_BASE_URL=https://kolmar.example\n' }), 'https://kolmar.example', '기본값 파일');
    assert.strictEqual(resolve({ env: 'PUBLIC_BASE_URL=https://env.example\n', def: 'PUBLIC_BASE_URL=https://kolmar.example\n' }), 'https://env.example', '.env가 기본값 파일보다 우선');
    assert.strictEqual(resolve({ env: 'PUBLIC_BASE_URL=\n', def: 'PUBLIC_BASE_URL=https://kolmar.example\n' }), 'https://kolmar.example', '.env에 빈 값이면 기본값 파일');
    assert.strictEqual(resolve({ real: 'https://real.example', def: 'PUBLIC_BASE_URL=https://kolmar.example\n' }), 'https://real.example', '실제 환경변수가 최우선');
    for (const bad of ['http://kolmar.example', 'https://evil.example/x?y', 'javascript:alert(1)', 'https://a b', '']) {
      assert.strictEqual(resolve({ def: `PUBLIC_BASE_URL=${bad}\n` }), undefined, `잘못된 기본값은 무시: ${bad}`);
    }
    assert.strictEqual(resolve({ def: 'SMTP_USER=x@y.example\nPUBLIC_BASE_URL=https://kolmar.example\n' }), 'https://kolmar.example');
    assert.notStrictEqual(process.env.SMTP_USER, 'x@y.example', '기본값 파일은 PUBLIC_BASE_URL 말고는 읽지 않음');
  } finally {
    if (saved === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // ⑩ POST /api/run reset: 보조 서버를 임시 폴더 복사본으로 띄워(실제 output·.env를 건드리지 않음) 가짜 n8n 웹훅으로 실행한다
  //    reset 없음 → IMAP 결과·처리 중 기록·직접 쓴 메일·첨부 유지 / reset: true → 모두 지우고 오류 기록만 남김
  {
    const http = require('http'); const os = require('os'); const { spawn } = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kolma-reset-'));
    fs.mkdirSync(path.join(tmp, 'server')); fs.mkdirSync(path.join(tmp, 'output', 'inbox-attachments'), { recursive: true });
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'server'))) fs.copyFileSync(path.join(__dirname, '..', 'server', f), path.join(tmp, 'server', f));
    const stateFile = path.join(tmp, 'output', 'results.json');
    const attFile = path.join(tmp, 'output', 'inbox-attachments', 'M1_abc_1.txt');
    fs.writeFileSync(attFile, 'ATT');
    fs.writeFileSync(stateFile, JSON.stringify({ run: { status: 'done' }, stars: { S01: ['M1'] }, errors: [{ kind: '시험 오류' }], composed: [{ id: 'Mc', composed: true }],
      pending: { M2: { id: 'M2', ingestedAt: new Date().toISOString() } },
      results: [{ id: 'F01', subject: '테스트' }, { id: 'M1', source: 'imap', attachments: [{ storedFile: 'M1_abc_1.txt' }] }] }));
    const hooks = [];
    const n8n = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)).on('end', () => { hooks.push(JSON.parse(b || '{}')); r.end('{}'); }); }).listen(0);
    await new Promise((ok) => n8n.once('listening', ok));
    const port = await new Promise((ok) => { const s = http.createServer().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
    const child = spawn(process.execPath, [path.join(tmp, 'server', 'server.js')], { stdio: 'ignore',
      env: { ...process.env, HELPER_PORT: String(port), N8N_URL: `http://127.0.0.1:${n8n.address().port}`, HELPER_AUTH: '', N8N_READY_GATE: '', SMTP_USER: '', SMTP_PASS: '' } });
    const call = (method, url, body) => fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const saved = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    try {
      for (let i = 0; i < 50; i++) { if (await call('GET', '/api/state').then((r) => r.ok, () => false)) break; await new Promise((ok) => setTimeout(ok, 100)); }
      for (const body of [{ noise: true }, { reset: 'true' }]) {
        assert.strictEqual((await call('POST', '/api/run', body)).status, 200);
        const st = saved();
        assert.deepStrictEqual(st.results.map((r) => r.id), ['M1'], `reset 없음(${JSON.stringify(body)}): IMAP 결과만 남는다`);
        assert.deepStrictEqual([Object.keys(st.pending), st.composed.length, st.errors.length, fs.existsSync(attFile)], [['M2'], 1, 1, true], '처리 중 기록·직접 쓴 메일·오류·첨부 유지');
        assert.strictEqual(st.stars, undefined, '별표는 지금처럼 새 실행 때 비워진다');
      }
      assert.deepStrictEqual(hooks, [{ noise: true, reset: false }, { noise: false, reset: false }], 'reset이 정확히 true가 아니면 n8n에 reset:false (문의 이력 유지)');
      assert.strictEqual((await call('POST', '/api/star', { staff: 'S01', id: 'M1', on: true })).status, 200);
      assert.deepStrictEqual(saved().stars, { S01: ['M1'] });
      assert.strictEqual((await call('POST', '/api/run', { reset: true })).status, 200);
      const st = saved();
      assert.deepStrictEqual([st.results, st.pending, st.composed, st.stars], [[], {}, [], undefined], 'reset: IMAP 결과·처리 중 기록·직접 쓴 메일·별표를 모두 비운다');
      assert.deepStrictEqual(st.errors, [{ kind: '시험 오류' }], 'reset: 오류 기록은 남긴다');
      assert.ok(!fs.existsSync(attFile), 'reset: 저장 첨부 파일을 지운다');
      assert.strictEqual(st.run.status, 'requested');
      assert.strictEqual(hooks.length, 3, 'reset도 같은 테스트 세트 실행(n8n 웹훅)을 요청한다');
      assert.strictEqual(hooks[2].reset, true, 'reset: n8n에 문의 이력 비우기를 요청한다');
      assert.strictEqual((await (await call('GET', '/api/state')).json()).results.length, 0);
    } finally {
      child.kill(); n8n.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  // ⑪ 워크플로우의 문의 이력 비우기: reset:true 웹훅 실행에서만, 이력 테이블만, 이력 조회보다 앞에서. 실패하면 실행을 멈춘다(오류 기록)
  {
    const node = (name) => wf.nodes.find((n) => n.name === name);
    const resetIf = new Function('$', `return (${expr('문의 이력 초기화?')});`);
    const hook = (body, executed = !!body) => (name) => ({ isExecuted: executed && name === '웹훅 (대시보드 실행)', first: () => ({ json: { body } }) });
    assert.strictEqual(resetIf(hook({ noise: false, reset: true })), true);
    for (const body of [{ noise: false, reset: false }, { noise: true }, { reset: 'true' }, null]) assert.strictEqual(resetIf(hook(body)), false, `이력 유지: ${JSON.stringify(body)}`);
    for (const body of [undefined, null]) assert.strictEqual(resetIf(hook(body, true)), false, `웹훅 본문이 비어 있어도 오류 없이 false: ${body}`);
    const del = node('문의 이력 비우기');
    assert.deepStrictEqual([del.parameters.resource, del.parameters.operation, del.parameters.dataTableId.value], ['row', 'deleteRows', 'kolmar_inquiry_history'], '이력 테이블의 행만 지운다');
    assert.ok(!wf.nodes.some((n) => n.type === 'n8n-nodes-base.dataTable' && n.parameters.operation === 'deleteRows' && n.parameters.dataTableId.value === 'kolmar_customers'), '고객 목록은 지우지 않는다');
    assert.ok(del.executeOnce && del.alwaysOutputData && !del.onError, '지울 행이 없어도 계속, 삭제 실패는 실행 중단');
    const next = (n) => wf.connections[n].main.map((b) => b.map((l) => l.node));
    assert.deepStrictEqual(next('이력 테이블 준비'), [['문의 이력 초기화?']]);
    assert.deepStrictEqual(next('문의 이력 초기화?'), [['문의 이력 비우기'], ['기존 고객 목록 (시드)']]);
    assert.deepStrictEqual(next('문의 이력 비우기'), [['기존 고객 목록 (시드)']]);
  }

  // ⑫ reset 후 빈 이력에서 테스트 20건·신규 IMAP 고객 구분 + 빈 receivedAt/중복 mailId·IMAP Date 헤더 방어
  {
    const seedNode = wf.nodes.find((n) => n.name === '기존 고객 목록 (시드)');
    const seedRows = new Function(seedNode.parameters.jsCode)();
    let pipe = (await loadInbox()).map((m) => ({ json: { ...m, llm: { enabled: false } } }));
    for (const f of ['01_cleanse.js', '02_attachment_scan.js', '03_build_ai_request.js', '05_mock_analyze.js', '06_judge.js', '07_drafts.js']) {
      pipe = f.startsWith('03') ? runNode(f, seedRows, { '첨부 스캔': pipe }) : runNode(f, pipe);
    }
    // 문의 이력 비우기 뒤 문의 이력 조회(alwaysOutputData)는 빈 행 [{}]을 반환한다
    const cust20 = runNode('11_customer.js', [], { '초안 생성': pipe, '고객 목록 조회': seedRows, '문의 이력 조회': [{ json: {} }] });
    const byId = Object.fromEntries(cust20.map((x) => [x.json.id, x.json.customer]));
    assert.deepStrictEqual([byId.F04.status, byId.F04.projectCode], ['기존 고객', 'PRJ-2026-014']);
    assert.deepStrictEqual([byId.F11.status, byId.F11.projectCode], ['기존 고객', 'PRJ-2025-089']);
    assert.deepStrictEqual([byId.F13.status, byId.F13.projectCode], ['기존 고객', 'PRJ-2026-014']);
    assert.deepStrictEqual([byId.F06.status, byId.F08.status], ['확인 필요', '확인 필요']);
    const counts = cust20.reduce((a, { json: { customer: c } }) => ((a[c.status] = (a[c.status] || 0) + 1), a), {});
    assert.deepStrictEqual(counts, { '기존 고객': 3, '확인 필요': 2, '신규 고객 후보': 15 }, 'reset 후 빈 이력에서는 재문의 0건');

    // reset 이후 새 IMAP 메일: 삭제된 이력이 없으면 신규 고객 후보, 이력이 보존된 일반 실행이면 재문의, 기존 고객은 여전히 기존 고객
    const newImap = { json: { ...pipe[0].json, id: 'M_NEW1', source: 'imap', receivedAt: '2026-12-10 15:00',
      from: { name: '박고객', email: 'buyer@newco.example', raw: '박고객 <buyer@newco.example>' },
      extracted: { ...pipe[0].json.extracted, '고객사명': '뉴코' } } };
    const oldImap = { json: { ...pipe[0].json, id: 'M_OLD1', source: 'imap', receivedAt: '2026-12-10 15:05',
      from: { name: '이하은', email: 'haeun.lee@ganada-intl.example', raw: '이하은 <haeun.lee@ganada-intl.example>' },
      extracted: { ...pipe[0].json.extracted, '고객사명': '가나다인터내셔널' } } };
    const afterReset = runNode('11_customer.js', [], { '초안 생성': [newImap, oldImap], '고객 목록 조회': seedRows, '문의 이력 조회': [{ json: {} }] });
    assert.strictEqual(afterReset[0].json.customer.status, '신규 고객 후보', 'reset 후 빈 이력에서 새 IMAP 메일은 신규 고객 후보');
    assert.deepStrictEqual([afterReset[1].json.customer.status, afterReset[1].json.customer.projectCode], ['기존 고객', 'PRJ-2026-014'], '기존 고객은 reset 후에도 유지');

    const prevHist = [{ json: { mailId: 'M_PREV', receivedAt: '2026-12-01 10:00', company: '뉴코', email: 'buyer@newco.example', domain: 'newco.example' } }];
    const keptHist = runNode('11_customer.js', [], { '초안 생성': [newImap], '고객 목록 조회': seedRows, '문의 이력 조회': prevHist });
    assert.strictEqual(keptHist[0].json.customer.status, '재문의', '이력 보존 실행에서는 이전 IMAP 문의가 재문의로 판정된다');

    // receivedAt이 비어 있는 이력 행은 이전 문의로 오판정하지 않는다 + histRows·batch 중복 mailId는 한 번만 센다
    const blankDateHist = [{ json: { mailId: 'M_NODATE', receivedAt: '', company: '뉴코', email: 'buyer@newco.example', domain: 'newco.example' } }];
    const noFalseAgain = runNode('11_customer.js', [], { '초안 생성': [newImap], '고객 목록 조회': seedRows, '문의 이력 조회': blankDateHist });
    assert.strictEqual(noFalseAgain[0].json.customer.status, '신규 고객 후보', 'receivedAt이 빈 이력 행은 재문의 근거로 쓰지 않는다');
    const secondMail = { json: { ...newImap.json, id: 'M_NEW2', receivedAt: '2026-12-10 16:00' } };
    const dupHist = [{ json: { mailId: 'M_NEW1', receivedAt: '2026-12-10 15:00', company: '뉴코', email: 'buyer@newco.example', domain: 'newco.example' } }];
    const deduped = runNode('11_customer.js', [], { '초안 생성': [newImap, secondMail], '고객 목록 조회': seedRows, '문의 이력 조회': dupHist });
    assert.match(deduped[1].json.customer.basis, /이전 문의 1건/, 'DB 이력과 이번 묶음에 같은 mailId가 겹쳐도 중복 집계하지 않는다');

    // IMAP Date 헤더에 "Date: " 접두사가 없거나 잘못된 날짜여도 NaN이 생기지 않는다
    const { fromImap } = require('../server/mailbox');
    const mNoPrefix = await fromImap({ messageId: '<dt-1@newco.example>', from: '박고객 <buyer@newco.example>', subject: '문의', text: '본문',
      date: '2026-12-10T05:53:03.000Z', headers: { date: 'Thu, 10 Dec 2026 05:53:03 GMT' } });
    assert.ok(!mNoPrefix.dateRaw.includes('NaN') && /^2026-12-10 /.test(mNoPrefix.dateRaw), `접두사 없는 Date 헤더 파싱: ${mNoPrefix.dateRaw}`);
    const mBadDate = await fromImap({ messageId: '<dt-2@newco.example>', from: '박고객 <buyer@newco.example>', subject: '문의', text: '본문',
      date: '2026-12-10T05:53:03.000Z', headers: { date: 'not-a-date' } });
    assert.ok(!mBadDate.dateRaw.includes('NaN') && /^2026-12-10 /.test(mBadDate.dateRaw), `잘못된 Date 헤더는 fallback 사용: ${mBadDate.dateRaw}`);
  }

  console.log('test-b-track: 모든 확인 통과');
})().catch((e) => { console.error(e); process.exit(1); });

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
  for (const { json: m } of notified) {
    const a = m.salesAlert;
    assert.ok(a && a.to[0].id === 'S01' && /kolmar-test\.example$/.test(a.to[0].email), `${m.id} 영업 알림 받는 사람은 가상 주소(실주소는 .env)`);
    assert.ok(a.subject.includes(m.judgement.signal) && a.subject.includes(m.judgement.priority.level), `${m.id} 제목에 신호등·우선순위`);
    for (const s of m.summary) assert.ok(a.html.includes(s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')), `${m.id} 3줄 요약`);
    assert.ok(a.html.includes(`https://mail.example.test/#S01/inbox/${m.id}`), `${m.id} 웹 메일함 링크`);
    assert.ok(!(m.attachments || []).length || a.html.includes('https://mail.example.test/api/attachment/'), `${m.id} 첨부는 절대 링크`);
    assert.deepStrictEqual([a.delivered, a.deliveredAt, m.notification.delivered, m.notification.deliveredAt], [false, null, false, null]);
  }
  assert.ok(!fs.readFileSync(path.join(CODE, '08_notify.js'), 'utf8').includes('gmail.com'), '08_notify.js에 실제 gmail 주소가 없다');

  // ⑦ 영업 알림 결과 기록: SMTP 미설정(false 쪽) → 미발송, 발송 성공 → deliveredAt, 발송 실패 → 미발송(발송 실패)
  const rec = (input) => runNode('12_sales_alert.js', input, { '담당자 알림 생성': notified });
  const none = rec(notified);
  assert.ok(none.every((i) => i.json.salesAlert.delivered === false && i.json.salesAlert.deliveredAt === null && /미발송\(SMTP 미설정\)/.test(i.json.salesAlert.delivery)));
  assert.ok(none.every((i) => !('html' in i.json.salesAlert)), '알림 html은 결과에 다시 저장하지 않는다');
  const sent = rec(notified.map((_, i) => ({ json: i === 0 ? { error: 'Connection refused' } : { messageId: `<m${i}@x>`, accepted: ['sales@kolmar-test.example'] } })));
  assert.match(sent[0].json.salesAlert.delivery, /미발송\(발송 실패: Connection refused\)/);
  assert.ok(sent.slice(1).every((i) => i.json.salesAlert.delivered && i.json.salesAlert.deliveredAt));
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
  assert.ok(col > 0 && res.getRow(2).getCell(col).value === '미발송(SMTP 미설정)');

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
      assert.deepStrictEqual(hooks[0], { noise: true }, 'n8n 웹훅 호출은 그대로');
      assert.strictEqual((await call('POST', '/api/star', { staff: 'S01', id: 'M1', on: true })).status, 200);
      assert.deepStrictEqual(saved().stars, { S01: ['M1'] });
      const csrf = await fetch(`http://127.0.0.1:${port}/api/run`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"reset":true,"x":"="}' });
      assert.strictEqual(csrf.status, 415, '폼(text/plain)으로 온 reset은 거부(CSRF)');
      assert.deepStrictEqual([saved().results.length, fs.existsSync(attFile), hooks.length], [1, true, 2], '거부된 reset은 아무것도 지우거나 실행하지 않는다');
      assert.strictEqual((await call('POST', '/api/run', { reset: true })).status, 200);
      const st = saved();
      assert.deepStrictEqual([st.results, st.pending, st.composed, st.stars], [[], {}, [], undefined], 'reset: IMAP 결과·처리 중 기록·직접 쓴 메일·별표를 모두 비운다');
      assert.deepStrictEqual(st.errors, [{ kind: '시험 오류' }], 'reset: 오류 기록은 남긴다');
      assert.ok(!fs.existsSync(attFile), 'reset: 저장 첨부 파일을 지운다');
      assert.strictEqual(st.run.status, 'requested');
      assert.strictEqual(hooks.length, 3, 'reset도 같은 테스트 세트 실행(n8n 웹훅)을 요청한다');
      assert.strictEqual((await (await call('GET', '/api/state')).json()).results.length, 0);
    } finally {
      child.kill(); n8n.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  console.log('test-b-track: 모든 확인 통과');
})().catch((e) => { console.error(e); process.exit(1); });

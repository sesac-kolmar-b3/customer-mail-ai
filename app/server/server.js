// 보조 서버 (http://localhost:3000)
//  - 메일함 시뮬레이터: n8n이 수신 메일을 가져가는 곳 (POST /api/inbox/fetch)
//  - 결과 수신: n8n이 분석 결과·알림을 저장 (POST /api/results, /api/run/complete), 실패 기록 (POST /api/run/error)
//  - 영업 검토: 초록 승인·전달 (POST /api/review/forward), 노랑·빨강 고객 회신 발송 (POST /api/review/reply) — 버튼을 눌렀을 때만
//    SMTP가 설정돼 있으면 n8n 발송 웹훅으로 실제 발송, 없으면 미발송으로 기록 (delivered·deliveredAt)
//  - 대시보드 화면 (GET /) 과 결과 xlsx 다운로드 (GET /api/export.xlsx)
//  - 접근 통제: .env의 HELPER_AUTH가 있으면 모든 요청에 HTTP Basic 인증 (n8n은 공유 비밀 헤더), 발송은 수신자 허용목록 검사
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadEnv } = require('./env');
loadEnv();
const mailbox = require('./mailbox');
const report = require('./report');
const policy = require('./mail-policy');

const ROOT = path.join(__dirname, '..');
const OUTPUT = path.join(ROOT, 'output');
const STATE_FILE = path.join(OUTPUT, 'results.json');
const XLSX_FILE = path.join(OUTPUT, '테스트결과_메일분석.xlsx');
const PORT = +(process.env.HELPER_PORT || 3000);
const N8N_URL = process.env.N8N_URL || 'http://localhost:5678';
const WEBHOOK = `${N8N_URL}/webhook/kolmar-inquiry-run`;
// n8n 웹훅(실행·발송)은 공유 비밀 헤더가 있어야 받는다 (n8n 자격 증명은 scripts/setup-n8n.js가 같은 값으로 만든다)
const SECRET_HEADERS = { [policy.SECRET_HEADER]: policy.webhookSecret() };
// 메일 프로그램에서 여는 링크(첨부·웹 메일함)의 기준 주소. 운영은 .env의 PUBLIC_BASE_URL (예: https://메일함 주소)
const PUBLIC_BASE = (process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`).trim().replace(/\/+$/, '');

// 승인된 담당자 알림을 n8n 발송 웹훅(SMTP)으로 실제 발송한다.
// 가상 도메인(.example·.test·.invalid) 주소는 실제로 받을 수 없으므로 빼고, SMTP 설정이 없으면 보내지 않는다(미발송 기록).
// 남은 실제 주소 중 허용목록(mail-policy.js) 밖 주소가 하나라도 있으면 발송 전체를 멈춘다.
const realAddr = (p) => p && p.email && !/\.(example|test|invalid|localhost)$/i.test(p.email);
// 이름은 고객 메일에서 온다 — 따옴표·꺾쇠·쉼표·줄바꿈을 지워 수신자 주입(허용목록 우회)을 막는다.
const fmtAddr = (p) => { const name = String(p.name || '').replace(/["<>,;\r\n]/g, '').trim(); return `${name ? `"${name}" ` : ''}<${p.email}>`; };
// 담당자 실제 주소는 .env에서만 읽는다(공개 저장소에 개인 메일을 두지 않음). 코드·화면·워크플로우에는 가상 주소만 있다.
const REAL_STAFF = { S01: process.env.SALES_STAFF_EMAIL || process.env.SMTP_USER, S02: process.env.FORMULA_STAFF_EMAIL, S03: process.env.CONTAINER_STAFF_EMAIL };
const withReal = (p) => (p && (REAL_STAFF[p.id] || '').trim() ? { ...p, email: REAL_STAFF[p.id].trim() } : p);
const smtpOn = () => !!((process.env.SMTP_USER || '').trim() && (process.env.SMTP_PASS || '').trim());
// 고객이 보낸 원본 첨부를 실제 파일로 붙인다 (메일 프로그램에서 로그인 없이 열림)
const attachFiles = (list) => (list || []).map((a) => {
  const p = a && a.storedFile && mailbox.attachmentPath(a.storedFile);
  return p ? { name: a.name || path.basename(p), mime: mailbox.MIME[path.extname(p).slice(1).toLowerCase()] || 'application/octet-stream', base64: fs.readFileSync(p).toString('base64') } : null;
}).filter(Boolean);
async function sendViaN8n(n) {
  const to = (n.to || []).map(withReal).filter(realAddr); const cc = (n.cc || []).map(withReal).filter(realAddr);
  if (!to.length) return { skipped: '받는 사람이 모두 가상 주소' };
  const blocked = policy.blockedRecipients([...to, ...cc].map((p) => p.email));
  if (blocked.length) {
    console.warn(`[발송 중단] 허용목록 밖 수신자: ${blocked.join(', ')} — 제목: ${n.subject}`);
    return { ok: false, blocked, accepted: [], error: `허용목록 밖 수신자 ${blocked.join(', ')} — 발송 전체 중단` };
  }
  if (!smtpOn()) return { skipped: 'SMTP 미설정' };
  try {
    const r = await fetch(`${N8N_URL}/webhook/kolmar-send`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...SECRET_HEADERS }, signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ from: `"${String(n.fromName || '콜마 문의 자동 분석').replace(/"/g, '')}" <${process.env.SMTP_USER.trim()}>`, to: to.map(fmtAddr).join(', '), cc: cc.map(fmtAddr).join(', '), subject: n.subject, html: n.html, attachments: attachFiles(n.attachments) }),
    });
    const j = await r.json().catch(() => ({ ok: false, error: `n8n 응답 ${r.status}` }));
    return { ok: !!j.ok, messageId: j.messageId || '', accepted: j.accepted || [], error: j.error || (j.ok ? '' : `n8n 응답 ${r.status}`) };
  } catch (e) {
    return { ok: false, accepted: [], error: `n8n 발송 웹훅 호출 실패: ${e.message}` };
  }
}
const textHtml = (body) => `<div style="font-family:'Pretendard','Malgun Gothic','Apple SD Gothic Neo',sans-serif;font-size:14px;color:#1c1b29;white-space:pre-wrap;line-height:1.7;max-width:760px">${escHtml(body)}</div>`;

// ── 처리 실패 기록·운영 담당 알림 (n8n Error Trigger, AI 분석 실패) ──
// 같은 실행·같은 종류의 오류는 한 번만 알린다. 받는 사람: OPS_EMAIL, 없으면 영업 담당자(SALES_STAFF_EMAIL·SMTP_USER)
const alerted = new Set();
function recordError(e) {
  const err = { at: new Date().toISOString(), ...e };
  state.errors = [...(state.errors || []), err].slice(-200);
  console.error(`[처리 오류] ${err.kind} — 실행 ${err.executionId || '-'} ${err.mailId || ''} ${err.node || ''}: ${err.message}`);
  const key = `${err.kind}:${err.executionId || err.mailId || err.at}`;
  // 발송 웹훅 자체가 실패한 경우는 메일로 알리면 같은 실패가 되풀이되므로 기록만 한다
  if (!alerted.has(key) && !err.sendPath) {
    alerted.add(key);
    const to = (process.env.OPS_EMAIL || process.env.SALES_STAFF_EMAIL || process.env.SMTP_USER || '').trim();
    const lines = [`종류: ${err.kind}`, `시각: ${new Date(err.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}`, `n8n 실행: ${err.executionId || '-'}${err.url ? ` (${err.url})` : ''}`,
      err.node && `실패 노드: ${err.node}`, err.mailId && `메일: ${err.mailId}`, `내용: ${err.message}`, '',
      '문의 메일은 사라지지 않았습니다. 웹 메일함 결과, 보조 서버 output/results.json의 pending·errors, n8n 실행 기록에서 원본을 확인하세요.', PUBLIC_BASE].filter((x) => x !== undefined && x !== false && x !== null);
    const send = to ? sendViaN8n({ to: [{ name: '운영 담당', email: to }], subject: `[콜마 문의 자동 분석] 처리 오류 — ${err.kind}`, html: textHtml(lines.join('\n')), fromName: '콜마 문의 자동 분석 (오류 알림)' })
      : Promise.resolve({ skipped: '운영 담당 주소 없음 (OPS_EMAIL)' });
    send.then((s) => { Object.assign(err, { alert: policy.deliveryOf(s, '운영 담당 알림') }); save(); }).catch(() => {});
  }
  return err;
}
// 받은 뒤 결과가 오지 않는 IMAP 메일(n8n 중단·멈춤, 보조 서버 재시작 등 Error Trigger가 못 잡는 경우)도 운영 담당에게 알린다
const STALE_MS = +(process.env.PENDING_STALE_MIN || 15) * 60000;
function checkStalePending() {
  for (const p of Object.values(state.pending || {})) {
    if (p.staleAlerted || Date.now() - Date.parse(p.ingestedAt) < STALE_MS) continue;
    p.staleAlerted = new Date().toISOString();
    recordError({ kind: '수신 메일 처리 미완료', executionId: p.executionId, mailId: p.id, message: `${p.from} · ${p.subject || '(제목 없음)'} — 받은 지 ${Math.round((Date.now() - Date.parse(p.ingestedAt)) / 60000)}분이 지나도 분석 결과가 없음${p.error ? ` (${p.error})` : ''}` });
    save();
  }
}
setInterval(checkStalePending, Math.min(STALE_MS, 60000)).unref();
fs.mkdirSync(OUTPUT, { recursive: true });

// start.js 로 띄우면 n8n이 최신 워크플로우를 로드할 때까지 실행을 막는다 (npm run server 단독 실행 시에는 바로 허용)
let n8nReady = process.env.N8N_READY_GATE !== '1';
const waitReady = async (ms) => { const t = Date.now(); while (!n8nReady && Date.now() - t < ms) await new Promise((ok) => setTimeout(ok, 500)); return n8nReady; };

const llmInfo = () => ({ enabled: !!(process.env.OPENAI_API_KEY || '').trim(), model: process.env.OPENAI_MODEL || 'gpt-5.4-mini', baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1' });

let state = { run: { status: 'idle' }, results: [] };
if (fs.existsSync(STATE_FILE)) {
  try { state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { /* 무시 */ }
  // 서버가 꺼질 때 진행 중이던 실행은 끝나지 않으므로 '중단'으로 정리
  if (['running', 'requested'].includes(state.run.status)) state.run = { ...state.run, status: 'error', error: '이전 실행이 완료되지 않고 중단되었습니다. 다시 실행하세요.' };
}
// 화면 실시간 갱신 (SSE): 상태가 바뀌어 저장될 때마다 열린 화면에 'state' 이벤트만 보낸다.
// 화면은 이벤트를 받을 때만 /api/state를 다시 읽는다 — 8초마다 전체 상태(약 250KB)를 받아가던 폴링을 대체
const listeners = new Set();
const notify = () => { for (const res of listeners) res.write('event: state\ndata: {}\n\n'); };
const save = () => { fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8'); notify(); };
// 새 분석 실행(대시보드·수동)은 결과를 비우되, 실제 메일함(IMAP)으로 받은 결과·처리 중 기록·오류 기록·직접 쓴 메일은 남긴다 (별표는 남기지 않음)
// reset: 웹 메일함을 완전히 비운다 — IMAP 결과·처리 중 기록·직접 쓴 메일도 지운다. 오류 기록(운영 감사용)만 남긴다
const freshState = (run, reset = false) => ({ run, results: reset ? [] : state.results.filter((r) => r.source === 'imap'), composed: reset ? [] : state.composed || [], pending: reset ? {} : state.pending || {}, errors: state.errors || [] });

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const s = Buffer.concat(chunks).toString('utf8');
      try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(new Error('JSON 파싱 실패')); }
    });
    req.on('error', reject);
  });
}

// ── 영업 담당자 검토 (승인·전달 / 고객 회신 발송) ──
// 담당자 전달·고객 회신에는 자동 발송이 없다. 아래 API는 영업 담당자가 화면에서 버튼을 눌렀을 때만 호출된다.
// (영업 담당자 본인에게 가는 분석 알림만 n8n이 분석 직후 자동으로 보낸다 — 08_notify.js·12_sales_alert.js)
// 기록 필드: sentAt = 영업 담당자가 승인·전송을 처리한 시각(화면 호환용 이름, 실제 발송 시각 아님)
//           delivered·deliveredAt = SMTP가 실제로 받아 준 경우에만 true·시각, delivery = 사람이 읽는 결과 문구
const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 담당자 전달 메일: 화면의 '담당자 전달 승인 대기' 카드에 보이는 모습 그대로 보낸다 (고치지 않고 승인해도, 고친 뒤 승인해도 같은 형식)
const initialOf = (name) => (String(name || '?').replace(/^\(.*?:\s*/, '').trim()[0] || '?').toUpperCase();
const colorOf = (v) => { let h = 0; for (const c of String(v)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h}, 45%, 45%)`; };
const SIGNAL_COLOR = { '초록': ['#1e8e3e', '#e6f4ea'], '노랑': ['#b06000', '#fef7e0'], '빨강': ['#c5221f', '#fce8e6'] };
// 머리말: 신호등 · 문의유형 · 판정 사유 (담당자가 메일 첫 화면에서 바로 판단하도록)
function signalHeadHtml(r) {
  const j = r.judgement || {}; const [fg, bg] = SIGNAL_COLOR[j.signal] || ['#555', '#eee'];
  return `<div style="padding:10px 14px;border-radius:10px;background:${bg};border-left:5px solid ${fg};margin:0 0 16px">
    <span style="display:inline-block;padding:2px 10px;border-radius:12px;background:${fg};color:#fff;font-weight:700">● ${escHtml(j.signal || '-')}</span>
    <span style="display:inline-block;padding:2px 10px;border-radius:12px;background:#f1f3f4;margin-left:6px">${escHtml((r.extracted || {})['문의유형'] || '문의유형 확인 필요')}</span>
    <div style="font-size:12px;color:#5f6368;margin-top:6px">판정 사유: ${escHtml((j.reasons || []).join(' / ') || '-')}</div></div>`;
}
function forwardHtml(r, body, base = '') {
  const who = r.from.name || r.from.email;
  const to = (r.to && (r.to.raw || r.to.email)) || '';
  return `<div style="font-family:'Pretendard','Malgun Gothic','Apple SD Gothic Neo',sans-serif;font-size:14px;color:#1c1b29;max-width:760px">
  ${signalHeadHtml(r)}
  <div style="white-space:pre-wrap;line-height:1.7;margin:4px 0 18px">${escHtml(body)}</div>
  <div style="font-size:12px;font-weight:700;color:#a09fb2;margin:0 0 8px 2px">[고객사 메일 원문]</div>
  <div style="background:#f7f7fa;border-radius:12px;padding:16px 18px 18px">
    <div style="font-size:16px;font-weight:700;margin-bottom:14px">${escHtml(r.subject || '(제목 없음)')}</div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin-bottom:12px"><tr>
      <td style="width:46px;vertical-align:top"><div style="width:34px;height:34px;border-radius:50%;background:${colorOf(r.from.email)};color:#fff;font-weight:700;font-size:14px;line-height:34px;text-align:center">${escHtml(initialOf(who))}</div></td>
      <td style="vertical-align:top;font-size:13px"><b style="font-size:14px">${escHtml(who)}</b> <span style="color:#6b6a7e;font-size:12px">&lt;${escHtml(r.from.email)}&gt;</span><div style="color:#6b6a7e;font-size:12px;margin-top:2px">받는 사람: ${escHtml(to)}</div></td>
      <td style="vertical-align:top;text-align:right;white-space:nowrap;color:#6b6a7e;font-size:12px">${escHtml(r.receivedAt || '')} (KST)</td>
    </tr></table>
    <div style="white-space:pre-wrap;line-height:1.75;font-size:13.5px;padding-left:46px;word-break:break-word">${escHtml(r.body || '(본문 없음)')}</div>
    ${translationHtml(r)}${attachmentCardsHtml(r, base)}
  </div></div>`;
}
// 외국어 메일이면 원문 아래 한국어 번역(AI)을 붙인다 — 담당자가 받은 메일에서 바로 읽을 수 있게
function translationHtml(r) {
  const tr = r.analysis && r.analysis.translation_ko;
  if (!(r.language && r.language.needsTranslation) || !tr || !(tr.body || tr.subject)) return '';
  return `<div style="margin:14px 0 0 46px;padding:12px 14px;border-radius:10px;background:#eef3fe;font-size:13px"><div style="font-size:11.5px;font-weight:700;color:#3b5bdb;margin-bottom:6px">🌐 한국어 번역 · AI</div>${tr.subject ? `<b>${escHtml(tr.subject)}</b>` : ''}<div style="white-space:pre-wrap;line-height:1.7;margin-top:6px">${escHtml(tr.body || '')}</div></div>`;
}
// 첨부: 화면의 첨부 카드처럼 (누르면 파일이 열린다 — 메일 프로그램에서도 열리도록 서버 주소를 붙인 링크).
// 실제 발송 때는 원본 파일도 메일 첨부로 붙는다(attachFiles) — 링크는 웹 메일함 로그인이 필요할 수 있다
function attachmentCardsHtml(r, base = '') {
  const scan = (r.attachmentScan && r.attachmentScan.results) || [];
  const icon = (ext) => ({ pdf: '📕', xlsx: '📗', docx: '📘', zip: '🗜', jpg: '🖼', jpeg: '🖼', png: '🖼' }[ext] || '📄');
  const cards = (r.attachments || []).map((a, i) => {
    const st = scan[i] || {}; const ok = !st.status || st.status === '정상';
    const href = `${base}/api/attachment/${encodeURIComponent(a.storedFile)}`;
    return `<a href="${href}" target="_blank" style="display:inline-block;width:210px;margin:0 10px 10px 0;border:1px solid #ecebf3;border-radius:10px;background:#fff;text-decoration:none;color:#1c1b29;vertical-align:top;overflow:hidden">
      <div style="height:64px;line-height:64px;text-align:center;font-size:28px;background:#f4f6fa">${ok ? icon(a.ext) : '🔒'}</div>
      <div style="padding:7px 10px 2px;font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(a.name)}</div>
      <div style="padding:0 10px 8px;font-size:11.5px">${ok ? `<span style="color:#1d7a3d;font-weight:700">정상</span> <span style="color:#a09fb2">${(a.size / 1024).toFixed(0)}KB</span>` : `<span style="color:#bf2b23;font-weight:700">${escHtml(st.status)} · ${escHtml(st.issue || '')}</span>`}</div></a>`;
  }).join('');
  return cards ? `<div style="margin:14px 0 0 46px">${cards}</div>` : '';
}
function findForReview(id, type) {
  const r = state.results.find((x) => x.id === id && !x.excluded);
  if (!r || !r.review) throw Object.assign(new Error('검토 대상 메일이 없습니다.'), { code: 404 });
  if (r.review.type !== type) throw Object.assign(new Error(`이 메일은 '${r.review.type}' 대상입니다.`), { code: 400 });
  return r;
}

async function writeXlsx() {
  const { wb } = await report.buildWorkbook(state);
  await wb.xlsx.writeFile(XLSX_FILE);
}

let inboxSet = 'dataset';
const routes = {
  // ── 대시보드 ──
  'GET /': (req, res) => send(res, 200, fs.readFileSync(path.join(ROOT, 'public', 'mail.html')), 'text/html; charset=utf-8'), // 웹메일 화면
  'GET /dashboard': (req, res) => send(res, 200, fs.readFileSync(path.join(ROOT, 'public', 'index.html')), 'text/html; charset=utf-8'), // 분석 대시보드
  'GET /api/state': async (req, res) => {
    let compare = null;
    if (state.results.some((r) => r.judgement)) { try { compare = await report.compareAll(state.results); } catch (e) { compare = { error: e.message }; } }
    send(res, 200, { ...state, llm: llmInfo(), n8nUrl: N8N_URL, n8nReady, compare });
  },
  'GET /api/answer-key': async (req, res) => send(res, 200, await report.loadAnswerKey()),
  'GET /api/events': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n'); // 끊기면 브라우저가 3초 뒤 자동 재연결
    listeners.add(res);
    const keepAlive = setInterval(() => res.write(': ping\n\n'), 25000); // 프록시가 유휴 연결을 끊지 않게
    req.on('close', () => { clearInterval(keepAlive); listeners.delete(res); });
  },
  'POST /api/run': async (req, res) => {
    const body = await readBody(req);
    // 되돌릴 수 없는 초기화는 Content-Type: application/json 요청만 받는다 — 다른 사이트의 폼(text/plain)이
    // 브라우저에 남은 Basic 인증으로 메일함을 지우는 CSRF를 막는다 (application/json 교차 요청은 CORS 사전 확인에서 막힘)
    if (body.reset === true && !/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'reset은 Content-Type: application/json 요청만 받습니다.' });
    // n8n 실행이 도중에 실패하면 완료 통보가 오지 않으므로, 5분이 지나면 다시 실행할 수 있게 한다
    if (state.run.status === 'running' && Date.now() - new Date(state.run.startedAt).getTime() < 5 * 60000) {
      return send(res, 409, { error: '이미 실행 중입니다.' });
    }
    if (!(await waitReady(90000))) return send(res, 503, { error: 'n8n이 아직 워크플로우를 불러오는 중입니다. 잠시 후 다시 실행하세요.' });
    // set: 'dataset'(기본) | 'holdout'(과적합 검증용 test_holdout/) — n8n이 /api/inbox/fetch로 메일을 가져갈 때 쓴다
    inboxSet = body.set === 'holdout' ? 'holdout' : 'dataset';
    // reset: true(정확히 불리언)일 때만 메일함 전체 초기화. IMAP 첨부는 모두 지워지는 결과·처리 중 기록의 것이라 폴더째 지운다
    const reset = body.reset === true;
    if (reset) fs.rmSync(mailbox.INBOX_ATT_DIR, { recursive: true, force: true });
    state = freshState({ status: 'requested', requestedAt: new Date().toISOString(), noise: !!body.noise, set: inboxSet, trigger: 'dashboard' }, reset);
    save();
    try {
      // n8n 시작 직후에는 워크플로우 활성화가 끝나기 전까지 웹훅이 404를 낼 수 있어 잠시 재시도한다
      let r;
      for (let i = 0; i < 6; i++) {
        r = await fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json', ...SECRET_HEADERS }, body: JSON.stringify({ noise: !!body.noise }) });
        if (r.status !== 404) break;
        await new Promise((ok) => setTimeout(ok, 2500));
      }
      if (!r.ok) throw new Error(`n8n 웹훅 응답 ${r.status}: ${(await r.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)}`);
      send(res, 200, { ok: true });
    } catch (e) {
      state.run = { status: 'error', error: `n8n 워크플로우를 호출하지 못했습니다. n8n이 실행 중이고 워크플로우가 게시(활성화)되어 있는지 확인하세요. (${e.message})` };
      save();
      send(res, 502, { error: state.run.error });
    }
  },
  // 초록: [승인·전달] (본문 없이 호출) 또는 [수정 후 전달] (subject·body 포함)
  'POST /api/review/forward': async (req, res) => {
    const b = await readBody(req);
    let r;
    try { r = findForReview(b.id, '전달 승인'); } catch (e) { return send(res, e.code || 400, { error: e.message }); }
    if (r.review.status !== '승인 대기') return send(res, 409, { error: `이미 처리된 메일입니다 (${r.review.status}).` });
    const edited = typeof b.body === 'string' && b.body.trim();
    const now = new Date().toISOString();
    // 고치지 않고 승인해도, 고친 뒤 승인해도 화면 카드와 같은 형식 (본문: 고친 내용 또는 AI 요약 초안)
    if (edited) r.notification.subject = String(b.subject || r.notification.subject).trim();
    const base = process.env.PUBLIC_BASE_URL ? PUBLIC_BASE : req.headers.host ? `${String(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers.host}` : '';
    r.notification.html = forwardHtml(r, edited ? b.body : ((r.draft && r.draft.bodyKo) || (r.summary || []).join('\n')), base);
    r.notification.sentAt = now; // 처리 시각(화면 호환). 실제 발송 여부·시각은 delivered·deliveredAt
    const who = edited ? '영업 담당자 수정 후 전달' : '영업 담당자 승인 후 전달';
    const sent = await sendViaN8n(r.notification);
    Object.assign(r.notification, policy.deliveryOf(sent, who, now), { sendResult: sent });
    r.review = { ...r.review, status: '전달 완료', decidedAt: now, edited: !!edited };
    save();
    send(res, 200, { ok: true, result: r });
  },
  // 노랑·빨강: [승인·전송] (본문 없이 호출 → AI 초안 그대로) 또는 [수정 후 전송] (subject·body 포함)
  // target: 'date' → 초록 메일의 희망 일정 확인 회신 (dateDraft / review.dateReply)
  'POST /api/review/reply': async (req, res) => {
    const b = await readBody(req);
    const isDate = b.target === 'date';
    let r;
    try { r = findForReview(b.id, isDate ? '전달 승인' : '고객 회신'); } catch (e) { return send(res, e.code || 400, { error: e.message }); }
    if (isDate && (!r.dateDraft || !r.review.dateReply)) return send(res, 400, { error: '희망 일정 확인 회신 대상이 아닙니다.' });
    const cur = isDate ? r.review.dateReply : r.review;
    if (!['승인 대기', '초안'].includes(cur.status)) return send(res, 409, { error: `이미 발송된 회신입니다 (${cur.status}).` });
    const d = (isDate ? r.dateDraft : r.draft) || {};
    const lang = b.lang === 'en' && d.bodyCustomer ? 'en' : 'ko';
    const original = lang === 'en' ? d.bodyCustomer : d.bodyKo;
    const editedReq = typeof b.body === 'string';
    if (editedReq && !b.body.trim()) return send(res, 400, { error: '본문이 비어 있습니다.' });
    const body = editedReq ? b.body : original;
    const subject = String((editedReq && b.subject) || d.subject).trim();
    // 승인 후 고객에게 실제 발송: SMTP가 있고 받는 주소가 허용목록 안이면 보낸다. 아니면 미발송으로 기록한다.
    const now = new Date().toISOString();
    const approver = (r.review.approver && r.review.approver.name) || '영업 담당자';
    const sent = await sendViaN8n({ to: [mailbox.parseAddress(d.to)], subject, html: textHtml(body), fromName: `한국콜마 ${approver}` });
    // status '발송 완료'는 '영업 승인·전송 처리 완료'(화면 호환용 이름), sentAt은 처리 시각. 실제 발송 여부는 sent.delivered
    const done = { ...cur, status: '발송 완료', sentAt: now, sent: {
      to: d.to, subject, body, lang,
      edited: body !== original || subject !== d.subject,
      ...policy.deliveryOf(sent, editedReq ? '영업 담당자 수정 후 전송' : '영업 담당자 승인 후 전송', now), sendResult: sent } };
    if (isDate) r.review = { ...r.review, dateReply: done }; else r.review = done;
    save();
    send(res, 200, { ok: true, result: r, ...(done.sent.delivered ? {} : { warning: done.sent.delivery }) });
  },
  // 별표: 담당자별로 서버에 저장해 어느 PC에서 열어도 같은 별표가 보인다 (state.stars = { S01: ['F02', ...] })
  // 새 분석 실행(/api/run)이 결과를 비우면 별표도 함께 비워진다
  'POST /api/star': async (req, res) => {
    const b = await readBody(req);
    const staff = String(b.staff || ''); const id = String(b.id || '');
    if (!/^S\d{2}$/.test(staff)) return send(res, 400, { error: '담당자 값이 올바르지 않습니다.' });
    if (!state.results.some((r) => r.id === id)) return send(res, 404, { error: '메일이 없습니다.' });
    const stars = { ...(state.stars || {}) };
    const set = new Set(stars[staff] || []);
    if (b.on) set.add(id); else set.delete(id);
    stars[staff] = [...set];
    state.stars = stars;
    save();
    send(res, 200, { ok: true, staff, stars: stars[staff] });
  },
  // 새 메일 쓰기: 초안과 별개로 담당자가 직접 쓰는 일반 메일. 보낸 메일은 state.composed에 남아 그 담당자의 보낸편지함에 보인다
  //  실제 발송은 고객 회신과 같은 경로(n8n SMTP) — SMTP 미설정이거나 받는 주소가 모두 가상(.example 등)이면 미발송(발송 시뮬레이션)
  //  허용목록 밖 주소가 하나라도 있으면 보내지 않고 기록만 남긴 뒤 403
  'POST /api/compose': async (req, res) => {
    const b = await readBody(req);
    const staff = String(b.staff || ''); const subject = String(b.subject || '').trim(); const body = String(b.body || '');
    if (!/^S\d{2}$/.test(staff)) return send(res, 400, { error: '담당자 값이 올바르지 않습니다.' });
    const parse = (v) => String(v || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).map((x) => {
      const m = x.match(/^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>$/) || x.match(/^()([^<>\s]+@[^<>\s]+)$/);
      return m ? { name: m[1].replace(/"/g, '').trim(), email: m[2] } : { bad: x };
    });
    const to = parse(b.to); const cc = parse(b.cc);
    const bad = [...to, ...cc].filter((x) => x.bad);
    if (bad.length) return send(res, 400, { error: `이메일 주소 형식이 올바르지 않습니다: ${bad.map((x) => x.bad).join(', ')}` });
    if (!to.length) return send(res, 400, { error: '받는 사람을 입력하세요.' });
    if (!subject && !body.trim()) return send(res, 400, { error: '제목이나 본문을 입력하세요.' });
    const fromName = String(b.fromName || '').slice(0, 40);
    const sent = await sendViaN8n({ to, cc, subject, html: textHtml(body), fromName });
    const now = new Date().toISOString();
    const result = policy.deliveryOf(sent, '', now);
    const mail = {
      id: `M${Date.now()}`, composed: true, staff, fromName, to, cc, subject, body, sentAt: now, // sentAt = 처리 시각(화면 호환)
      ...result,
      // 화면(mail.html)은 '발송 시뮬레이션' 문구로 '실제로 나가지 않음' 안내를 띄운다
      delivery: sent.skipped ? `발송 시뮬레이션 — ${sent.skipped}` : result.delivery,
    };
    state.composed = [...(state.composed || []), mail];
    save();
    send(res, sent.blocked ? 403 : sent.ok === false ? 502 : 200, { ok: sent.ok !== false || !!sent.skipped, mail, error: sent.ok === false ? sent.error : '' });
  },
  'GET /api/export.xlsx': async (req, res) => {
    await writeXlsx();
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(XLSX_FILE))}`,
    });
    fs.createReadStream(XLSX_FILE).pipe(res);
  },

  // ── n8n이 호출하는 API ──
  'POST /api/n8n-ready': (req, res) => { n8nReady = true; notify(); console.log('[보조 서버] n8n 워크플로우 로드 완료 — 실행 가능'); send(res, 200, { ok: true }); },
  'POST /api/inbox/fetch': async (req, res) => {
    const body = await readBody(req);
    const mails = await mailbox.loadInbox({ noise: !!body.noise, set: inboxSet });
    state = freshState({ status: 'running', startedAt: new Date().toISOString(), noise: !!body.noise, trigger: body.trigger || 'manual', executionId: body.executionId || null, received: mails.length });
    save();
    const llm = llmInfo();
    send(res, 200, mails.map((m) => ({ ...m, llm, publicBase: PUBLIC_BASE })));
  },
  // 실제 메일함(IMAP) 수신: n8n Email Trigger가 새 메일마다 호출. 버튼 실행과 달리 기존 결과를 지우지 않고 덧붙인다
  //  - 받은 즉시 pending에 기록한다 → 뒤 노드가 실패해도(IMAP은 이미 읽음 처리) 문의가 사라지지 않는다. 결과가 저장되면 지운다
  //  - prior: 이전에 IMAP으로 받은 메일. 1차 정제가 같은 규칙으로 한 통씩 들어온 중복 메일을 거른다 (결과에는 저장하지 않음)
  'POST /api/inbox/ingest': async (req, res) => {
    const b = await readBody(req);
    const mail = await mailbox.fromImap(b);
    // 우리 발송 계정(SMTP_USER)이 보낸 메일(영업 자동 알림·운영 알림·승인 전달)이 감시 중인 받은편지함에 다시 들어오면 분석하지 않는다
    // — 알림이 새 문의로 분석되어 또 알림을 보내는 반복을 막는다. 1차 정제가 ownMail 표시를 보고 버린다
    const own = (process.env.SMTP_USER || '').trim().toLowerCase();
    if (own && String(mail.from.email || '').trim().toLowerCase() === own) {
      console.log(`[IMAP] 발송 계정이 보낸 메일이라 분석하지 않음: ${mail.subject}`);
      return send(res, 200, { ...mail, ownMail: true });
    }
    // 이미 처리한(결과 저장 또는 처리 중인) Message-ID가 다시 오면 건너뛴다 — 재분석(LLM 호출)·영업 알림·담당자 알림 없이 기존 결과 유지.
    // 처리 실패(failedAt)로 남은 메일은 다시 받으면 처리한다. 1차 정제가 alreadyProcessed 표시를 보고 버린다
    const mid = mail.messageId;
    if (mid && (state.results.some((r) => r.messageId === mid) || Object.values(state.pending || {}).some((p) => p.messageId === mid && !p.failedAt))) {
      console.log(`[IMAP] 이미 처리한 메일(Message-ID ${mid})이라 다시 분석하지 않음: ${mail.subject}`);
      return send(res, 200, { ...mail, alreadyProcessed: true });
    }
    // 같은 테스트 태그(X-Kolmar-Id)로 다른 메일이 또 오면 앞 결과를 덮어쓰지 않게 ID를 바꾼다 (중복 판정은 1차 정제가 한다)
    if (state.results.some((r) => r.id === mail.id && r.messageId && r.messageId !== mail.messageId)) {
      mail.id = `${mail.id}-${require('crypto').createHash('sha1').update(mail.messageId || String(Date.now())).digest('hex').slice(0, 4).toUpperCase()}`;
    }
    // 중복으로 제외된 결과는 원본 후보가 아니다 — 같은 Message-ID가 다시 오면 자기 중복본을 원본으로 삼아 분석 결과를 덮어쓰게 된다
    const prior = state.results.filter((r) => r.source === 'imap' && r.id !== mail.id && !r.excluded)
      .map(({ id, receivedAt, receivedEpoch, from, subject, body, attachments }) => ({ id, receivedAt, receivedEpoch, from, subject, body, attachments: (attachments || []).map(({ name, size }) => ({ name, size })) }));
    const now = new Date().toISOString();
    state.pending = { ...(state.pending || {}), [mail.id]: { id: mail.id, messageId: mail.messageId, subject: mail.subject, from: mail.from.raw || mail.from.email, ingestedAt: now, executionId: b.executionId || null } };
    state.run = { ...state.run, status: 'running', startedAt: now, trigger: 'imap', executionId: b.executionId || null, error: undefined };
    save();
    send(res, 200, { ...mail, llm: llmInfo(), publicBase: PUBLIC_BASE, prior });
  },
  'POST /api/results': async (req, res) => {
    const r = await readBody(req);
    if (!r.id) return send(res, 400, { error: 'id 없음' });
    state.results = state.results.filter((x) => x.id !== r.id).concat([{ ...r, savedAt: new Date().toISOString() }]);
    if (state.pending && state.pending[r.id]) { const { [r.id]: done, ...rest } = state.pending; state.pending = rest; }
    if (state.run.status !== 'running') state.run = { ...state.run, status: 'running', startedAt: state.run.startedAt || new Date().toISOString() };
    // IMAP으로 받은 메일이 중복·빈 메일로 제외되면 완료 통보 경로를 타지 않으므로, 처리 대기 메일이 없으면 여기서 실행을 끝낸다
    if (r.excluded && state.run.trigger === 'imap' && !Object.keys(state.pending || {}).length) state.run = { ...state.run, status: 'done', finishedAt: new Date().toISOString() };
    // AI 분석 실패(외부 API 오류·시간 초과)는 결과를 노랑으로 남기고(06_judge.js) 운영 담당에게도 알린다
    if (r.analysisMeta && r.analysisMeta.error) recordError({ kind: 'AI 분석 실패', executionId: state.run.executionId, mailId: r.id, message: String(r.analysisMeta.error).slice(0, 300) });
    save();
    send(res, 200, { ok: true, id: r.id, delivered: r.notification ? 'outbox' : 'excluded' });
  },
  // n8n Error Trigger(같은 워크플로우 안)가 실행 실패 때 호출: 오류 기록 + 운영 담당 알림 + 이 실행으로 받은 IMAP 메일을 '처리 실패'로 표시
  'POST /api/run/error': async (req, res) => {
    const b = await readBody(req);
    const ex = b.execution || {};
    const node = ex.lastNodeExecuted || '';
    const err = recordError({ kind: '워크플로우 실행 실패', executionId: ex.id || null, url: ex.url || '', node, mode: ex.mode || '',
      message: String((ex.error && (ex.error.message || ex.error.description)) || '알 수 없는 오류').slice(0, 500),
      sendPath: ['발송 요청 (웹훅)', '발송 첨부 변환', '담당자 메일 발송 (SMTP)', '발송 결과 응답'].includes(node) });
    for (const p of Object.values(state.pending || {})) if (ex.id && String(p.executionId) === String(ex.id)) Object.assign(p, { failedAt: err.at, error: `${node}: ${err.message}` });
    if (ex.id && String(state.run.executionId) === String(ex.id)) state.run = { ...state.run, status: 'error', error: `n8n 실행 ${ex.id} 실패 (${node}): ${err.message}` };
    save();
    send(res, 200, { ok: true });
  },
  'POST /api/run/complete': async (req, res) => {
    const body = await readBody(req);
    // 신호등 분포는 저장된 전체 결과 기준 (IMAP은 메일이 한 통씩 들어와 이번 실행분만 세면 틀림)
    const signals = { '초록': 0, '노랑': 0, '빨강': 0 };
    state.results.forEach((r) => { if (r.judgement) signals[r.judgement.signal] = (signals[r.judgement.signal] || 0) + 1; });
    state.run = { ...state.run, status: 'done', finishedAt: new Date().toISOString(), executionId: body.executionId || state.run.executionId, signals };
    save();
    try { await writeXlsx(); } catch (e) { console.error('xlsx 생성 실패:', e.message); }
    send(res, 200, { ok: true, xlsx: path.relative(ROOT, XLSX_FILE) });
  },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (!policy.authorized(req.headers)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="kolmar-mail", charset="UTF-8"', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ error: '인증이 필요합니다.' }));
  }
  try {
    const m = url.pathname.match(/^\/api\/attachment\/([^/]+)$/);
    if (req.method === 'GET' && m) {
      const p = mailbox.attachmentPath(decodeURIComponent(m[1]));
      if (!p) return send(res, 404, { error: '첨부 없음' });
      const ext = path.extname(p).slice(1).toLowerCase();
      res.writeHead(200, { 'Content-Type': mailbox.MIME[ext] || 'application/octet-stream' });
      return fs.createReadStream(p).pipe(res);
    }
    const h = routes[`${req.method} ${url.pathname}`];
    if (!h) return send(res, 404, { error: 'not found' });
    await h(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  const l = llmInfo();
  console.log(`[보조 서버] 대시보드 http://localhost:${PORT}  |  n8n 웹훅 ${WEBHOOK}`);
  console.log(`[보조 서버] 분석 엔진: ${l.enabled ? `OpenAI (${l.model})` : '규칙 기반 대체 분석 (.env 에 OPENAI_API_KEY 없음)'}`);
  console.log((process.env.HELPER_AUTH || '').trim() ? '[보조 서버] 접근 통제: HTTP Basic 인증 사용 (HELPER_AUTH)'
    : '[보조 서버] ⚠ 접근 통제 꺼짐 — 외부에 공개하는 서버는 .env 에 HELPER_AUTH=아이디:비밀번호 를 설정하세요');
  checkStalePending(); // 꺼져 있던 동안 처리가 끝나지 않은 메일
});

// 발송·접근 통제 규칙 (보조 서버·n8n 설정 스크립트가 함께 쓴다). 서버를 띄우지 않고 scripts/test-b-track.js로 시험한다.
const crypto = require('crypto');

const trim = (v) => String(v || '').trim();
const lower = (v) => trim(v).toLowerCase();

// 사내 주소(.env의 담당자·운영·발송 계정)는 언제나 허용. 그 밖의 주소·도메인은 SEND_ALLOWLIST에 적어야 보낸다.
//  SEND_ALLOWLIST=customer@gmail.example,@partner.example,kolmar-test.example   (@로 시작하거나 @가 없으면 도메인)
function allowlist(env = process.env) {
  const own = ['SMTP_USER', 'SALES_STAFF_EMAIL', 'FORMULA_STAFF_EMAIL', 'CONTAINER_STAFF_EMAIL', 'OPS_EMAIL'].map((k) => lower(env[k])).filter(Boolean);
  const listed = String(env.SEND_ALLOWLIST || '').split(/[,;\s]+/).map(lower).filter(Boolean);
  return [...own, ...listed];
}
// 주소 하나만 허용한다. 쉼표·꺾쇠·따옴표·공백이 섞이면 SMTP 단계에서 수신자가 늘어날 수 있어 차단한다.
const SINGLE_ADDR = /^[^\s@<>,;"]+@[^\s@<>,;"]+$/;
const allowed = (email, list) => {
  const e = lower(email); const domain = e.split('@')[1] || '';
  if (!SINGLE_ADDR.test(e)) return false;
  return list.some((x) => (x.includes('@') && !x.startsWith('@') ? x === e : x.replace(/^@/, '') === domain));
};
// 목록 밖 주소를 돌려준다. 하나라도 있으면 호출한 쪽이 발송 전체를 멈춘다.
const blockedRecipients = (emails, env = process.env) => { const list = allowlist(env); return emails.filter((e) => !allowed(e, list)); };

// n8n 웹훅(kolmar-send·kolmar-inquiry-run)과 n8n→보조 서버 호출에 쓰는 공유 비밀 (헤더 X-Kolmar-Secret).
// WEBHOOK_SECRET이 없으면 이미 있는 비밀값(SMTP_PASS·HELPER_AUTH)에서 만든다 — 운영 .env에 키를 추가하지 않아도 바로 잠긴다.
// ponytail: 비밀값이 하나도 없는 개발 PC는 고정값. 그때는 HELPER_AUTH도 없어 보조 서버 인증 자체가 꺼져 있다.
function webhookSecret(env = process.env) {
  if (trim(env.WEBHOOK_SECRET)) return trim(env.WEBHOOK_SECRET);
  const seed = `${String(env.SMTP_PASS || '').replace(/\s+/g, '')}\n${trim(env.HELPER_AUTH)}`;
  return seed.trim() ? `k${crypto.createHash('sha256').update(`kolmar-webhook\n${seed}`).digest('hex').slice(0, 40)}` : 'kolmar-dev-secret';
}
const SECRET_HEADER = 'X-Kolmar-Secret';

const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// 보조 서버 인증: HELPER_AUTH(아이디:비밀번호)가 있으면 모든 요청에 HTTP Basic 인증을 요구한다 (브라우저가 로그인 창을 띄우므로 화면 코드는 그대로).
// n8n은 비밀번호 대신 공유 비밀 헤더로 들어온다. HELPER_AUTH가 비어 있으면 인증 없음(개발 PC·CI).
function authorized(headers, env = process.env) {
  const auth = trim(env.HELPER_AUTH);
  if (!auth) return true;
  if (headers[SECRET_HEADER.toLowerCase()] && same(headers[SECRET_HEADER.toLowerCase()], webhookSecret(env))) return true;
  const m = /^Basic\s+(.+)$/i.exec(headers.authorization || '');
  return !!m && same(Buffer.from(m[1], 'base64').toString('utf8'), auth);
}

// 발송 결과 → 기록 필드. 실제로 SMTP가 받아 준 경우에만 delivered·deliveredAt이 찬다 (sentAt은 처리 시각이라 따로 둔다)
function deliveryOf(sent, label, now = new Date().toISOString()) {
  const delivered = !!(sent && sent.ok);
  const why = !sent ? '발송 안 함' : sent.blocked ? `허용목록 밖 수신자 ${sent.blocked.join(', ')} — 발송 전체 중단` : sent.skipped || sent.error || '';
  return {
    delivered, deliveredAt: delivered ? now : null,
    delivery: `${label ? `${label} — ` : ''}${delivered ? `n8n SMTP 실제 발송 (${(sent.accepted || []).join(', ')})` : `미발송(${why})`}`,
    notSentReason: delivered ? '' : why,
  };
}

module.exports = { allowlist, blockedRecipients, webhookSecret, SECRET_HEADER, authorized, deliveryOf };

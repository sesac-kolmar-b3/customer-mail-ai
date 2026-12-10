// [1차 정제] 수신일시 KST 정규화 + 빈 메일·중복 메일 제거 (규칙 기반, AI 호출 전)
// 중복 비교 대상: 이번 실행 묶음 + (실제 메일함 수신이면) 보조 서버가 넘겨준 이전 수신 메일(prior) — IMAP은 한 통씩 들어오기 때문
// 모드: Run Once for All Items
// 발송 계정이 보낸 알림 메일(ownMail)과 이미 처리한 Message-ID의 재수신(alreadyProcessed)은 보조 서버가 표시 → 분석·알림 없이 버린다
const items = $input.all().filter((it) => !it.json.ownMail && !it.json.alreadyProcessed);

function toKst(dateRaw) {
  const m = String(dateRaw || '').match(/(\d{4})-(\d{1,2})-(\d{1,2}).*?(\d{1,2}):(\d{2})(?:.*?UTC\s*([+-])(\d{1,2}):?(\d{2}))?/);
  if (!m) return { kst: '', epoch: null, tz: '' };
  const [, y, mo, d, h, mi, sign, oh, om] = m;
  const offsetMin = sign ? (sign === '-' ? -1 : 1) * (+oh * 60 + +om) : 9 * 60; // 시간대 표기 없으면 KST
  const epoch = Date.UTC(+y, +mo - 1, +d, +h, +mi) - offsetMin * 60000;
  const k = new Date(epoch + 9 * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return {
    kst: `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`,
    epoch,
    tz: sign ? `UTC${sign}${p(+oh)}:${p(+om)}` : 'UTC+09:00',
  };
}

// 서명 구분선·공백만 있는 본문은 빈 본문으로 본다
const meaningful = (s) => String(s || '').replace(/[-_=~*\s]+/g, '').length > 0;
const normSubject = (s) => String(s || '').toLowerCase()
  .replace(/^\s*((re|fw|fwd|회신|전달|답장)\s*:\s*|\[(재발송|재전송|resend)\]\s*)+/gi, '')
  .replace(/\s+/g, '');
const normBody = (s) => String(s || '').toLowerCase().replace(/[\s:：|]+/g, '');

const mails = items.map((it) => {
  const { prior, ...mail } = it.json; // prior는 비교에만 쓰고 결과에 남기지 않는다
  const t = toKst(mail.dateRaw);
  return { ...mail, receivedAt: t.kst, receivedEpoch: t.epoch, originalTz: t.tz };
});
const hasAttachOf = (m) => (m.attachments || []).length > 0 || (m.declaredAttachments || []).length > 0;
const keyOf = (m) => [String(m.from && m.from.email || '').toLowerCase(),
  meaningful(m.body) ? normBody(m.body) : normSubject(m.subject), (m.attachments || []).map((a) => `${a.name}:${a.size}`).join(',')].join('||');

// 수신 순으로 처리해 먼저 온 메일을 원본으로 남긴다
const order = mails.map((m, i) => i).sort((a, b) => (mails[a].receivedEpoch ?? 0) - (mails[b].receivedEpoch ?? 0));
const seen = new Map();
const result = new Array(mails.length);
// 이전에 받은 메일을 먼저 원본으로 등록한다 (이번 묶음의 메일 자신은 제외)
const batchIds = new Set(mails.map((m) => m.id));
for (const it of items) for (const p of it.json.prior || []) {
  if (batchIds.has(p.id) || (!meaningful(p.subject) && !meaningful(p.body) && !hasAttachOf(p))) continue;
  if (!seen.has(keyOf(p))) seen.set(keyOf(p), p);
}

for (const i of order) {
  const m = mails[i];
  let cleanse;
  if (!meaningful(m.subject) && !meaningful(m.body) && !hasAttachOf(m)) {
    cleanse = { status: '빈 메일', reason: '제목·본문·첨부가 모두 비어 있음' };
  } else {
    const key = keyOf(m);
    if (seen.has(key)) {
      const orig = seen.get(key);
      cleanse = { status: '중복 메일', reason: `${orig.id}(${orig.receivedAt} 수신)과 발신자·본문·첨부가 동일`, duplicateOf: orig.id };
    } else {
      seen.set(key, m);
      cleanse = { status: '통과', reason: '' };
    }
  }
  result[i] = { json: { ...m, cleanse } };
}

return result;

// [1차 정제] 수신일시 KST 정규화 + 빈 메일·중복 메일 제거 (규칙 기반, AI 호출 전)
// 모드: Run Once for All Items
const items = $input.all();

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
  const mail = it.json;
  const t = toKst(mail.dateRaw);
  return { ...mail, receivedAt: t.kst, receivedEpoch: t.epoch, originalTz: t.tz };
});

// 수신 순으로 처리해 먼저 온 메일을 원본으로 남긴다
const order = mails.map((m, i) => i).sort((a, b) => (mails[a].receivedEpoch ?? 0) - (mails[b].receivedEpoch ?? 0));
const seen = new Map();
const result = new Array(mails.length);

for (const i of order) {
  const m = mails[i];
  const hasAttach = (m.attachments || []).length > 0 || (m.declaredAttachments || []).length > 0;
  let cleanse;
  if (!meaningful(m.subject) && !meaningful(m.body) && !hasAttach) {
    cleanse = { status: '빈 메일', reason: '제목·본문·첨부가 모두 비어 있음' };
  } else {
    const attachKey = (m.attachments || []).map((a) => `${a.name}:${a.size}`).join(',');
    const key = [String(m.from && m.from.email || '').toLowerCase(),
      meaningful(m.body) ? normBody(m.body) : normSubject(m.subject), attachKey].join('||');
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

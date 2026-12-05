// [수신 메일 변환 (IMAP)] Email Trigger(IMAP, Resolved 형식)가 준 메일을 보조 서버에 넘길 JSON으로 바꾼다.
// 첨부 바이너리는 base64로 옮기고, 판정에 필요한 헤더(Date·Message-ID·테스트 메일 표시)만 추린다.
// 모드: Run Once for All Items
const KEEP = ['date', 'message-id', 'x-kolmar-id', 'x-kolmar-date-raw'];
const addr = (a) => (a && (a.text || (a.value || []).map((v) => (v.name ? `${v.name} <${v.address}>` : v.address)).join(', '))) || '';

const items = $input.all();
const out = [];
for (let i = 0; i < items.length; i++) {
  const { json: j, binary } = items[i];
  const attachments = [];
  for (const [key, bin] of Object.entries(binary || {})) {
    // 바이너리가 파일 저장소에 있으면(id 있음) 버퍼로 읽고, 메모리에 있으면 data(base64)를 그대로 쓴다
    const base64 = bin.id || !bin.data ? (await this.helpers.getBinaryDataBuffer(i, key)).toString('base64') : bin.data;
    attachments.push({ filename: bin.fileName || key, contentType: bin.mimeType || '', base64 });
  }
  const headers = Object.fromEntries(Object.entries(j.headers || {}).filter(([k]) => KEEP.includes(k.toLowerCase())));
  out.push({ json: {
    messageId: j.messageId || '', subject: j.subject || '', from: addr(j.from), to: addr(j.to), date: j.date || '',
    text: j.text || '', headers, attachments, executionId: $execution.id,
  } });
}
return out;

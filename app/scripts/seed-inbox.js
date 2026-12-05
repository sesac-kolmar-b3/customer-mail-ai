// 테스트 메일을 영업 담당자 Gmail 받은편지함에 넣는다 (IMAP APPEND — '발송'이 아니라 메일함에 그대로 넣음).
// 보낸 사람(가상 고객 주소)·날짜·첨부가 원본 그대로 들어가고, n8n Email Trigger(IMAP)가 새 메일로 감지해 자동 분석한다.
// 사용: node scripts/seed-inbox.js F03            (한 통)
//       node scripts/seed-inbox.js F01 F03 F11     (여러 통)
//       node scripts/seed-inbox.js --all [--set holdout]
//       --clean : 넣기 전에 받은편지함의 안 읽은 메일(예: Google 환영 메일)을 읽음 처리 — 분석 대상에서 빼기 위해
// 계정: .env 의 SMTP_USER / SMTP_PASS (Gmail 앱 비밀번호 — IMAP에도 같은 값을 쓴다)
const { ImapFlow } = require('imapflow');
const MailComposer = require('nodemailer/lib/mail-composer');
const { loadEnv } = require('../server/env');
const mailbox = require('../server/mailbox');

loadEnv();
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const set = args.includes('--set') ? args[args.indexOf('--set') + 1] : 'dataset';
const ids = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--set');
const user = (process.env.SMTP_USER || '').trim();
const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
if (!user || !pass) { console.error('.env 에 SMTP_USER·SMTP_PASS(Gmail 앱 비밀번호)가 필요합니다.'); process.exit(1); }
if (!flag('--all') && !ids.length) { console.error('넣을 메일 ID(예: F03) 또는 --all 을 주세요.'); process.exit(1); }


(async () => {
  const all = await mailbox.loadInbox({ set });
  const mails = flag('--all') ? all : ids.map((id) => all.find((m) => m.id === id) || (() => { throw new Error(`메일 ${id} 없음 (${set})`); })());
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  try {
    if (flag('--clean')) {
      const unseen = await client.search({ seen: false });
      if (unseen.length) await client.messageFlagsAdd(unseen, ['\\Seen']);
      console.log(`안 읽은 기존 메일 ${unseen.length}통 읽음 처리`);
    }
    for (const m of mails) {
      // Message-ID는 넣을 때마다 새로: Gmail은 같은 Message-ID 메일을 같은 메일로 보고 다시 넣지 않는다(조용히 무시).
      // Date는 지금: Gmail이 Date 헤더로 메일함 도착 시각을 정하는데, n8n 트리거는 '활성화한 날 이후 도착'만 찾는다.
      // 원래 수신일시는 X-Kolmar-Date-Raw 로 보존 → 보조 서버가 이 값을 우선 써서 분석 결과는 데이터셋 경로와 같다.
      const messageId = `<${m.id}.${set}.${Date.now()}@kolmar-test.example>`;
      const date = new Date();
      const raw = await new MailComposer({
        from: m.from.raw, to: m.to.raw, subject: m.subject, text: m.body, date, messageId,
        // X-Kolmar-Id: 정답 비교용 원래 ID, X-Kolmar-Date-Raw: 원본 시간대 표기 보존
        headers: { 'X-Kolmar-Id': m.id, 'X-Kolmar-Date-Raw': m.dateRaw.replace(/\s*\([^)]*[^\x00-\x7F][^)]*\)/g, '') }, // 요일 '(토)' 같은 한글은 빼고 ASCII만
        attachments: (m.attachments || []).map((a) => ({ filename: a.name, path: mailbox.attachmentPath(a.storedFile) })),
      }).compile().build();
      // 플래그 없음 = 안 읽은 메일 → 트리거가 새 메일로 감지.
      // 메일함 도착 시각(INTERNALDATE)은 지금으로 둔다 — n8n 트리거는 '활성화한 날 이후 도착'(IMAP SINCE)만 찾으므로,
      // 원래 날짜로 넣으면 옛날 메일로 보고 건너뛴다. 원래 수신일시는 Date·X-Kolmar-Date-Raw 헤더에 그대로 있다.
      await client.append('INBOX', raw, []);
      console.log(`넣음: ${m.id} | ${m.from.raw} | ${m.subject || '(제목 없음)'} | 첨부 ${(m.attachments || []).length}개`);
    }
  } finally {
    lock.release();
    await client.logout();
  }
})().catch((e) => { console.error('실패:', e.message); process.exit(1); });

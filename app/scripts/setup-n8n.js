// n8n 준비: ① OpenAI 자격 증명(Header Auth) 생성 ② 워크플로우 가져오기 ③ 게시(웹훅 활성화). n8n이 꺼진 상태에서 실행.
// API 키는 .env 의 OPENAI_API_KEY 에서 읽어 n8n DB에 암호화 저장된다 (워크플로우 JSON·결과 파일에는 저장되지 않음).
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ROOT, N8N_BIN, n8nEnv } = require('./n8n-env');
const { webhookSecret, SECRET_HEADER } = require('../server/mail-policy');
const WF_ID = 'KolmaInquiryAI01';
const CRED_ID = 'KolmaOpenAIKey01';

const run = (args) => {
  console.log('> n8n', args.map((a) => a.replace(ROOT, '.')).join(' '));
  execFileSync(process.execPath, [N8N_BIN, ...args], { env: n8nEnv(), cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
};

// ① 자격 증명 — 키가 없으면 자리표시자로 만든다 (그때는 워크플로우가 규칙 기반 대체 분석 경로를 탄다)
const key = (process.env.OPENAI_API_KEY || '').trim();
const credFile = path.join(ROOT, '.n8n-data', `cred-import-${process.pid}.json`);
fs.mkdirSync(path.dirname(credFile), { recursive: true });
fs.writeFileSync(credFile, JSON.stringify([{
  id: CRED_ID,
  name: 'OpenAI API 키 (Header Auth)',
  type: 'httpHeaderAuth',
  data: { name: 'Authorization', value: `Bearer ${key || 'NOT_SET'}` },
}]), 'utf8');
try {
  run(['import:credentials', `--input=${credFile}`]);
} finally {
  fs.rmSync(credFile, { force: true }); // 평문 키가 담긴 임시 파일 즉시 삭제
}
console.log(`  OpenAI 자격 증명: ${key ? '설정됨' : '키 없음 (규칙 기반 대체 분석으로 동작)'}`);

// ①-2 알림 발송 SMTP 자격 증명 — SMTP_USER·SMTP_PASS(Gmail이면 앱 비밀번호)가 없으면 자리표시자 (그때는 발송 시뮬레이션)
const smtpUser = (process.env.SMTP_USER || '').trim();
const smtpPass = (process.env.SMTP_PASS || '').replace(/\s+/g, ''); // Gmail 앱 비밀번호는 4자씩 띄어 보여 주므로 공백 제거
const smtpFile = path.join(ROOT, '.n8n-data', `cred-smtp-${process.pid}.json`);
fs.writeFileSync(smtpFile, JSON.stringify([{
  id: 'KolmaSmtp01',
  name: '알림 발송 SMTP',
  type: 'smtp',
  // secure: 465(Gmail 기본)는 TLS 직접 연결. 587이나 로컬 시험용 수집기는 SMTP_SECURE=false
  data: { user: smtpUser || 'NOT_SET', password: smtpPass || 'NOT_SET', host: process.env.SMTP_HOST || 'smtp.gmail.com', port: +(process.env.SMTP_PORT || 465),
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : +(process.env.SMTP_PORT || 465) === 465 },
}]), 'utf8');
try {
  run(['import:credentials', `--input=${smtpFile}`]);
} finally {
  fs.rmSync(smtpFile, { force: true });
}
console.log(`  SMTP 자격 증명: ${smtpUser && smtpPass ? `설정됨 (${smtpUser})` : '없음 (승인 후 발송은 시뮬레이션)'}`);

// ①-3 영업 메일함 IMAP 자격 증명 — 같은 계정·앱 비밀번호로 받은편지함을 읽는다 (없으면 IMAP 트리거는 비활성)
const imapFile = path.join(ROOT, '.n8n-data', `cred-imap-${process.pid}.json`);
fs.writeFileSync(imapFile, JSON.stringify([{
  id: 'KolmaImap01',
  name: '영업 메일함 IMAP',
  type: 'imap',
  data: { user: smtpUser || 'NOT_SET', password: smtpPass || 'NOT_SET', host: process.env.IMAP_HOST || 'imap.gmail.com', port: +(process.env.IMAP_PORT || 993), secure: true, allowUnauthorizedCerts: false },
}]), 'utf8');
try {
  run(['import:credentials', `--input=${imapFile}`]);
} finally {
  fs.rmSync(imapFile, { force: true });
}
console.log(`  IMAP 자격 증명: ${smtpUser && smtpPass ? `설정됨 (${smtpUser} 받은편지함)` : '없음 (메일함 자동 수신 꺼짐)'}`);

// ①-4 공유 비밀 (Header Auth) — 발송·실행 웹훅 인증과 n8n → 보조 서버 호출에 같이 쓴다. 값은 보조 서버와 같은 규칙(mail-policy.js)으로 만든다
const secretFile = path.join(ROOT, '.n8n-data', `cred-secret-${process.pid}.json`);
fs.writeFileSync(secretFile, JSON.stringify([{ id: 'KolmaHelperKey01', name: '보조 서버·웹훅 공유 비밀 (Header Auth)', type: 'httpHeaderAuth', data: { name: SECRET_HEADER, value: webhookSecret() } }]), 'utf8');
try {
  run(['import:credentials', `--input=${secretFile}`]);
} finally {
  fs.rmSync(secretFile, { force: true });
}
console.log(`  공유 비밀(웹훅 인증): ${(process.env.WEBHOOK_SECRET || '').trim() ? 'WEBHOOK_SECRET' : process.env.SMTP_PASS || process.env.HELPER_AUTH ? '.env 비밀값에서 생성' : '개발용 기본값'}`);

// ② 워크플로우 가져오기 · ③ 게시
run(['import:workflow', `--input=${path.join(ROOT, 'n8n', 'workflow.json')}`]);
run(['publish:workflow', `--id=${WF_ID}`]);
console.log('n8n 준비 완료: 워크플로우', WF_ID);

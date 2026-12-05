// 1차 정제(빈 메일·중복 메일 제거) 검증용 노이즈 메일 생성. 정답 20건과 별도(test_noise/)로 관리한다.
const fs = require('fs');
const path = require('path');
const { loadInbox } = require('../server/mailbox');
const OUT = path.join(__dirname, '..', 'test_noise');
const fmt = (a) => (a.name ? `${a.name} <${a.email}>` : a.email);

(async () => {
  const mails = await loadInbox();
  const f01 = mails.find((m) => m.id === 'F01');
  const f14 = mails.find((m) => m.id === 'F14');
  const noise = [
    { id: 'N01', file: 'test_noise/N01.json', note: '빈 메일: 제목·본문·첨부 모두 없음',
      subject: '', from: 'no-reply-test <blank.sender@unknown-brand.example>', to: fmt(f01.to),
      dateRaw: '2026-11-18 (수) 09:01', body: '' },
    { id: 'N02', file: 'test_noise/N02.json', note: '빈 메일: 제목 없음 + 공백·서명 구분선만 있는 본문',
      subject: '   ', from: '김민수 <minsu@sample-brand.example>', to: fmt(f01.to),
      dateRaw: '2026-11-19 (목) 15:22', body: '\n\n   \n--\n' },
    { id: 'N03', file: 'test_noise/N03.json', note: '중복 메일: F01을 3분 뒤 동일 내용으로 재발송',
      subject: f01.subject, from: fmt(f01.from), to: fmt(f01.to),
      dateRaw: '2026-11-09 (월) 10:17', body: f01.body },
    { id: 'N04', file: 'test_noise/N04.json', note: '중복 메일: F14와 내용 동일 (공백·줄바꿈만 다름, 제목에 "[재발송]" 접두어)',
      subject: '[재발송] ' + f14.subject, from: fmt(f14.from), to: fmt(f14.to),
      dateRaw: '2026-11-19 (목) 12:40', body: f14.body.replace(/\n/g, '\n\n').replace(/: /g, ' :  ') },
  ];
  for (const n of noise) fs.writeFileSync(path.join(OUT, n.id + '.json'), JSON.stringify(n, null, 2), 'utf8');
  console.log('생성:', noise.map((n) => n.id).join(', '));
})();

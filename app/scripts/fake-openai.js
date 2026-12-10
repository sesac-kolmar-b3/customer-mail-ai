// 테스트 전용 가짜 OpenAI 서버 (기본 http://localhost:4010/v1, FAKE_OPENAI_PORT로 변경 가능) — n8n의 OpenAI 분기 배선 검증용. 외부 호출 없음.
// 요청 형식(json_schema, messages)을 검사하고, 스키마에 맞는 응답을 돌려준다.
// 고객사명은 모든 메일을 같은 이름으로 고정하면 11_customer.js의 같은 실행 묶음 비교에서 전부 '재문의'로 오판정되므로,
// 요청 본문에서 마스킹 토큰([CUSTOMER_1])·제목/본문/첨부 패턴으로 메일별 회사명을 추출한다(없으면 '(누락)').
const http = require('http');
const PORT = +(process.env.FAKE_OPENAI_PORT || 4010);

function extractCompany(text, subject) {
  const body = (text.split('[본문]\n')[1] || '').split('\n\n[첨부 내용]')[0] || '';
  const attach = text.split('[첨부 내용]\n')[1] || '';
  let m;
  if ((m = text.match(/\[CUSTOMER_\d+\]/))) return m[0];
  if ((m = subject.match(/^\s*\[([^\]]+)\]/))) return m[1].trim();
  if ((m = attach.match(/회사명\s*\|\s*([^\n|]+)/))) return m[1].replace(/\s+/g, ' ').trim();
  const intro = body.split(/\n|(?<=[.!])\s+/).map((l) => l.replace(/^.*?안녕하세요[.,!]?\s*/, '').trim())
    .find((l) => /입니다[.,]?$/.test(l) || /입니다[.,]\s/.test(l)) || '';
  if ((m = intro.match(/^([가-힣A-Za-z&]{2,})\s+[가-힣]*팀입니다/))) return m[1];
  if ((m = intro.match(/^([가-힣A-Za-z&]{2,}),?\s+(?:[가-힣A-Za-z]+\s+){0,2}?(?:\[SENDER_\d+\]|[가-힣]{2,4})입니다/)) && !/^(저희|이번|제품)$/.test(m[1])) return m[1];
  if ((m = body.match(/([一-鿿]{2,}(?:有限公司|公司))/))) return m[1];
  if ((m = body.match(/\bat ([A-Z][\w&]*(?: [A-Z][\w&]*)*)/))) return m[1];
  if ((m = body.match(/\|\s*([A-Z][\w&]*(?: [A-Z][\w&]*)+)\s*$/m))) return m[1];
  return '(누락)';
}

let n = 0;
http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c)).on('end', () => {
    n++;
    const r = JSON.parse(body);
    const ok = req.headers.authorization === 'Bearer sk-fake-test' && r.response_format && r.response_format.json_schema.strict === true;
    const text = r.messages[1].content[0].text;
    const subject = (text.match(/제목: (.*)/) || [])[1] || '';
    const company = extractCompany(text, subject);
    const images = r.messages[1].content.filter((c) => c.type === 'image_url').length;
    console.log(`[fake-openai] #${n} model=${r.model} auth/schema ok=${ok} images=${images} company=${company} subject=${subject}`);
    const content = {
      language: /[가-힣]/.test(subject) ? 'ko' : 'en', inquiry_type: '제형 개발', sender_name: '테스트', company,
      product_category: '스킨케어 / 크림', product_name: '', texture: '', color: '', efficacy: '', concept: '', certification: '', other: '',
      due_date: { type: '명시', original: '2026-12-31', normalized: '2026-12-31' }, urgent_expressions: [], attachment_mentioned: false,
      attachment_findings: '', conflicts: [], product_candidates: [],
      summary: [`[가짜 응답] ${subject}`, '요구사항', '일정'], translation_ko: { subject: '번역 제목', segments: [] },
    };
    res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(ok ? { choices: [{ message: { content: JSON.stringify(content), refusal: null } }], usage: { total_tokens: 123 } } : { error: { message: 'bad request shape' } }));
  });
}).listen(PORT, () => console.log(`[fake-openai] http://localhost:${PORT}/v1`));

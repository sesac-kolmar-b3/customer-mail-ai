// 테스트 전용 가짜 OpenAI 서버 (http://localhost:4010/v1) — n8n의 OpenAI 분기 배선 검증용. 외부 호출 없음.
// 요청 형식(json_schema, messages)을 검사하고, 스키마에 맞는 고정 응답을 돌려준다.
const http = require('http');
let n = 0;
http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c)).on('end', () => {
    n++;
    const r = JSON.parse(body);
    const ok = req.headers.authorization === 'Bearer sk-fake-test' && r.response_format && r.response_format.json_schema.strict === true;
    const text = r.messages[1].content[0].text;
    const subject = (text.match(/제목: (.*)/) || [])[1] || '';
    const images = r.messages[1].content.filter((c) => c.type === 'image_url').length;
    console.log(`[fake-openai] #${n} model=${r.model} auth/schema ok=${ok} images=${images} subject=${subject}`);
    const content = {
      language: /[가-힣]/.test(subject) ? 'ko' : 'en', inquiry_type: '제형 개발', sender_name: '테스트', company: '테스트사',
      product_category: '스킨케어 / 크림', product_name: '', texture: '', color: '', efficacy: '', concept: '', certification: '', other: '',
      due_date: { type: '명시', original: '2026-12-31', normalized: '2026-12-31' }, urgent_expressions: [], attachment_mentioned: false,
      attachment_findings: '', summary: [`[가짜 응답] ${subject}`, '요구사항', '일정'], translation_ko: { subject: '번역 제목', body: '번역 본문' },
    };
    res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(ok ? { choices: [{ message: { content: JSON.stringify(content), refusal: null } }], usage: { total_tokens: 123 } } : { error: { message: 'bad request shape' } }));
  });
}).listen(4010, () => console.log('[fake-openai] http://localhost:4010/v1'));

// 목업 HTML 생성: 마지막 n8n 실행 결과(output/results.json)를 대시보드에 내장해 서버 없이 열리는 단일 HTML로 저장
const fs = require('fs');
const path = require('path');
const report = require('../server/report');
const ROOT = path.join(__dirname, '..');

(async () => {
  const state = JSON.parse(fs.readFileSync(path.join(ROOT, 'output', 'results.json'), 'utf8'));
  if (!state.results || !state.results.length) throw new Error('결과가 없습니다. 먼저 대시보드에서 분석을 실행하세요.');
  const compare = await report.compareAll(state.results);
  const embedded = { ...state, compare, llm: null, n8nUrl: null };
  const json = JSON.stringify(embedded).replace(/</g, '\\u003c') /* </script> 조기 종료 방지 */;
  fs.mkdirSync(path.join(ROOT, 'mockup'), { recursive: true });
  const pages = [
    ['mail.html', 'index.html', '문의 메일함 — 목업 (실행 결과 스냅샷)'],
    ['index.html', 'dashboard.html', '고객 문의 자동 분석 대시보드 — 목업 (실행 결과 스냅샷)'],
  ];
  for (const [src, dst, title] of pages) {
    let html = fs.readFileSync(path.join(ROOT, 'public', src), 'utf8');
    html = html.replace('<script>', () => `<script>window.__EMBEDDED_STATE__ = ${json};</script>\n<script>`);
    html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`);
    html = html.replace(/href="\/dashboard"/g, 'href="dashboard.html"');
    fs.writeFileSync(path.join(ROOT, 'mockup', dst), html, 'utf8');
    console.log('목업 생성:', `mockup/${dst}`, `(${(html.length / 1024).toFixed(0)}KB)`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });

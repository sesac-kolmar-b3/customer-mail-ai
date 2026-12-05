// UI 작업용: n8n·API 키·npm install 없이 샘플 결과(테스트 메일 20건)로 화면 서버만 띄운다.
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'output', 'results.json');
if (!fs.existsSync(out)) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'fixtures', 'results.sample.json'), out);
}
require('../server/server.js');

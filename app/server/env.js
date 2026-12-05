// .env 로더 (의존성 없이). 이미 설정된 환경변수는 덮어쓰지 않는다.
const fs = require('fs');
const path = require('path');
function loadEnv(file = path.join(__dirname, '..', '.env')) {
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2].replace(/^(['"])(.*)\1$/, '$2');
    out[m[1]] = v;
    if (process.env[m[1]] === undefined || process.env[m[1]] === '') process.env[m[1]] = v;
  }
  return out;
}
module.exports = { loadEnv };

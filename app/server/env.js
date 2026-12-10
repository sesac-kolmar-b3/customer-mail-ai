// .env 로더 (의존성 없이). 이미 설정된 환경변수는 덮어쓰지 않는다.
// 순서: 실제 환경변수 > .env > .env.defaults(운영 배포 기본값) > 코드 기본값
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
// 운영 배포 기본값: scripts/deploy-pull.sh가 배포본 폴더에 쓴다 (gitignore, 로컬·CI에는 없음).
// 이 파일에서는 PUBLIC_BASE_URL만, https 주소(스킴+호스트[:포트])일 때만 받는다 — 형식이 틀리면 무시하고 코드 기본값을 쓴다
const DEFAULT_KEYS = { PUBLIC_BASE_URL: /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/?$/ };
function parseEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}
const unset = (k) => process.env[k] === undefined || process.env[k] === '';
function loadEnv(file = path.join(ROOT, '.env'), defaultsFile = path.join(ROOT, '.env.defaults')) {
  const out = parseEnvFile(file);
  for (const [k, v] of Object.entries(out)) if (unset(k)) process.env[k] = v;
  for (const [k, v] of Object.entries(parseEnvFile(defaultsFile))) {
    if (DEFAULT_KEYS[k] && DEFAULT_KEYS[k].test(v) && unset(k)) process.env[k] = v;
  }
  return out;
}
module.exports = { loadEnv };

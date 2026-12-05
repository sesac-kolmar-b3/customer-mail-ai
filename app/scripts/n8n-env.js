// n8n 실행 환경 공통 설정 (프로젝트 폴더 안 .n8n-data 사용)
const path = require('path');
const { loadEnv } = require('../server/env');
const ROOT = path.join(__dirname, '..');
loadEnv();
const N8N_BIN = path.join(ROOT, 'node_modules', 'n8n', 'bin', 'n8n');
const n8nEnv = () => ({
  ...process.env,
  N8N_USER_FOLDER: path.join(ROOT, '.n8n-data'),
  N8N_PORT: process.env.N8N_PORT || '5678',
  N8N_BLOCK_ENV_ACCESS_IN_NODE: 'false', // OpenAI 키를 $env 로 읽기 위함 (워크플로우에 키 저장 안 함)
  N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS: 'false',
  N8N_DIAGNOSTICS_ENABLED: 'false',
  N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
  N8N_PERSONALIZATION_ENABLED: 'false',
  N8N_SECURE_COOKIE: 'false',
  GENERIC_TIMEZONE: 'Asia/Seoul',
  TZ: 'Asia/Seoul',
});
module.exports = { ROOT, N8N_BIN, n8nEnv };

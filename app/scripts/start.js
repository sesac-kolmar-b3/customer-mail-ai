// 한 번에 실행: 워크플로우 빌드 → n8n 가져오기·게시 → n8n + 보조 서버(메일함 화면) 시작
const { spawn, execFileSync, execSync } = require('child_process');
const path = require('path');
const { ROOT, N8N_BIN, n8nEnv } = require('./n8n-env');

const skipSetup = process.argv.includes('--no-setup');

// 이전 실행이 남아 있으면(포트 사용 중) 워크플로우 갱신이 반영되지 않으므로 먼저 알린다
const ports = [process.env.N8N_PORT || 5678, process.env.HELPER_PORT || 3000];
for (const port of ports) {
  try {
    execSync(`node -e "require('net').createServer().once('error',()=>process.exit(1)).listen(${port},()=>process.exit(0))"`, { stdio: 'ignore' });
  } catch {
    console.error(`\n[시작 실패] 포트 ${port}이(가) 이미 사용 중입니다. 이전 실행을 Ctrl+C 또는 "npm run stop"으로 종료한 뒤 다시 실행하세요.\n`);
    process.exit(1);
  }
}

if (!skipSetup) {
  execFileSync(process.execPath, [path.join(ROOT, 'n8n', 'build-workflow.js')], { stdio: 'inherit', cwd: ROOT });
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'setup-n8n.js')], { stdio: 'inherit', cwd: ROOT });
}

const procs = [];
const stamp = () => new Date().toTimeString().slice(0, 8);
function start(name, args, env, onLine) {
  const p = spawn(process.execPath, args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const handle = (d, out) => d.toString().split(/\r?\n/).filter(Boolean).forEach((l) => {
    out(`${stamp()} [${name}] ${l}`);
    if (onLine) onLine(l);
  });
  p.stdout.on('data', (d) => handle(d, console.log));
  p.stderr.on('data', (d) => handle(d, console.error));
  p.on('exit', (code) => {
    console.log(`[${name}] 종료 (code ${code})`);
    procs.forEach((x) => x !== p && x.kill());
    process.exit(code || 0);
  });
  procs.push(p);
  return p;
}

start('n8n', [N8N_BIN, 'start'], n8nEnv());
start('server', [path.join(ROOT, 'server', 'server.js')], { ...process.env, N8N_READY_GATE: '1' });

// n8n은 CLI로 게시한 새 버전을 시작 후 잠시 뒤에야 적용한다(그 사이에는 이전 버전으로 실행됨).
// 버전 확인 웹훅이 방금 빌드한 번호를 돌려줄 때까지 기다린 뒤 보조 서버에 '실행 가능'을 알린다.
const fs = require('fs');
const BUILD = fs.readFileSync(path.join(ROOT, 'n8n', 'build-id.txt'), 'utf8').trim();
const N8N = `http://localhost:${process.env.N8N_PORT || 5678}`;
const HELPER = `http://localhost:${process.env.HELPER_PORT || 3000}`;
const t0 = Date.now();
let lastSeen = '';
(async function waitBuild() {
  while (Date.now() - t0 < 5 * 60000) {
    await new Promise((ok) => setTimeout(ok, 3000));
    try {
      const r = await fetch(`${N8N}/webhook/kolmar-inquiry-version`);
      if (r.ok) {
        const { build } = await r.json();
        if (build === BUILD) {
          const { webhookSecret, SECRET_HEADER } = require('../server/mail-policy');
          await fetch(`${HELPER}/api/n8n-ready`, { method: 'POST', headers: { [SECRET_HEADER]: webhookSecret() } });
          console.log(`${stamp()} [start] ✅ n8n이 최신 워크플로우(빌드 ${BUILD})로 준비됐습니다 — 메일함에서 분석을 실행하세요.`);
          return;
        }
        if (build !== lastSeen) { lastSeen = build; console.log(`${stamp()} [start] n8n이 아직 이전 워크플로우(빌드 ${build})로 동작 중 — 새 버전 적용을 기다립니다…`); }
      }
    } catch { /* n8n 기동 중 */ }
  }
  console.log(`${stamp()} [start] ⚠ 5분 안에 최신 워크플로우가 적용되지 않았습니다. n8n 편집기에서 워크플로우 게시 상태를 확인하세요.`);
})();
process.on('SIGINT', () => { procs.forEach((p) => p.kill()); process.exit(0); });
console.log('\n메일함: http://localhost:3000   대시보드: http://localhost:3000/dashboard   n8n 편집기: http://localhost:5678\n종료: Ctrl+C (또는 npm run stop)\n');

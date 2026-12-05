// 이 프로젝트에서 띄운 n8n·보조 서버 프로세스만 종료 (Windows / macOS / Linux)
const { execSync } = require('child_process');
const path = require('path');
const ROOT = path.join(__dirname, '..');
// start.js(부모)는 자식이 종료되면 스스로 끝나므로 n8n·태스크 러너·보조 서버만 종료한다
const pattern = /node_modules[\\/]n8n[\\/]bin[\\/]n8n|task-runner[\\/]dist[\\/]start\.js|server[\\/]server\.js/;
let list = [];
if (process.platform === 'win32') {
  // 출력을 UTF-8로 강제: 사용자 폴더 이름에 한글이 있으면 기본 코드페이지(CP949) 출력이 깨져 경로 비교가 실패한다
  const ps = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }";
  const out = require('child_process').execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
  list = out.split(/\r?\n/).filter(Boolean).map((l) => { const [pid, ...c] = l.split('\t'); return { pid: +pid, cmd: c.join('\t') }; });
} else {
  list = execSync('ps -eo pid=,args=', { encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => { const m = l.trim().match(/^(\d+)\s+(.*)$/); return { pid: +m[1], cmd: m[2] }; });
}
const mine = list.filter((p) => p.pid !== process.pid && p.cmd.toLowerCase().includes(ROOT.toLowerCase()) && pattern.test(p.cmd));
for (const p of mine) { try { process.kill(p.pid); console.log('종료:', p.pid, p.cmd.slice(-60)); } catch (e) { if (e.code !== 'ESRCH') console.log('실패:', p.pid, e.message); } }
if (!mine.length) console.log('실행 중인 프로세스가 없습니다.');

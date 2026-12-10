// 테스트 결과 xlsx 생성 + 정답표 비교
const path = require('path');
const ExcelJS = { get Workbook() { return require('exceljs').Workbook; } }; // xlsx 내보낼 때만 불러옴 → UI 작업은 npm install 없이 실행 가능

const ROOT = path.join(__dirname, '..');
const ANSWER_KEY = path.join(ROOT, 'dataset', 'dataset_answer_key.xlsx');
const FIELDS = ['수신일시', '발신자명', '발신자 이메일', '고객사명', '이메일 제목', '문의유형', '제품 분류', '제품명', '요구일자',
  '사용감', '색상', '효능 효과', '컨셉', '인증(비건/할랄/천연유기농)', '기타 정보'];
const REQUIRED = FIELDS.slice(0, 7);
const FILL = { '초록': 'FFE6F4EA', '노랑': 'FFFEF7E0', '빨강': 'FFFCE8E6', '제외': 'FFF1F3F4' };
const FONT = { '초록': 'FF1E8E3E', '노랑': 'FFB06000', '빨강': 'FFC5221F', '제외': 'FF5F6368' };

let answerCache = null;
async function loadAnswerKey() {
  if (answerCache) return answerCache;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(ANSWER_KEY);
  const ws = wb.getWorksheet('정답');
  const header = ws.getRow(1).values.map((v) => String(v || '').replace(/\*$/, '').trim());
  const rows = {};
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const o = {};
    row.values.forEach((v, i) => { if (header[i]) o[header[i]] = v == null ? '' : String(v.text || v.result || v).trim(); });
    if (o.ID) rows[o.ID] = o;
  });
  // 정답표 헤더 '인증' → 추출값 컬럼명과 맞춤
  for (const r of Object.values(rows)) r['인증(비건/할랄/천연유기농)'] = r['인증'] || '';
  answerCache = rows;
  return rows;
}

const missingLike = (v) => !v || /^\(/.test(String(v).trim());
const norm = (v) => String(v || '').toLowerCase().replace(/["'“”‘’「」]/g, '').replace(/\s+/g, '');
/** 필수값 비교: 둘 다 누락류면 일치, 한쪽만 누락이면 불일치, 그 외 동일·포함 관계면 일치 */
function compareValue(got, exp) {
  if (missingLike(exp) && missingLike(got)) return '일치';
  if (missingLike(exp) !== missingLike(got)) return '불일치';
  const a = norm(got); const b = norm(exp);
  if (a === b) return '일치';
  if (a && b && (a.includes(b) || b.includes(a))) return '일치';
  return '불일치';
}
/** 제품 분류 비교 (2026-12-04 사용자 결정): 문구가 똑같지 않아도 정답 텍스트가 포함되어 있으면 일치.
 *  대분류·소분류를 각각 비교하고, 정답의 괄호 안 표현은 대안으로 본다 — 예) 정답 "미스트(워터)" ↔ 결과 "수분 워터" → 일치,
 *  정답 "젤" ↔ 결과 "애프터 선 쿨링 젤" → 일치 */
function compareCategory(got, exp) {
  const base = compareValue(got, exp);
  if (base === '일치' || missingLike(exp) || missingLike(got)) return base;
  const parts = (v) => String(v).split('/').map((x) => x.trim());
  const alts = (v) => [v, v.replace(/\(.*?\)/g, ''), ...(v.match(/\(([^)]+)\)/g) || []).map((x) => x.slice(1, -1))].map(norm).filter(Boolean);
  const has = (g, e) => { const gn = norm(g); return !missingLike(g) && alts(e).some((x) => gn.includes(x) || x.includes(gn)); };
  const [g1, g2 = ''] = parts(got); const [e1, e2 = ''] = parts(exp);
  return has(g1, e1) && (!e2 || has(g2, e2)) ? '일치' : '불일치';
}

async function compareAll(results) {
  const key = await loadAnswerKey();
  const rows = [];
  for (const r of results.filter((x) => !x.excluded && x.judgement)) {
    const k = key[r.id];
    if (!k) continue;
    const fields = {};
    for (const f of REQUIRED) fields[f] = { got: (r.extracted || {})[f] || '', expected: k[f] || '', result: (f === '제품 분류' ? compareCategory : compareValue)((r.extracted || {})[f], k[f]) };
    rows.push({ id: r.id, signalGot: r.judgement.signal, signalExpected: k['예상 신호등'], signalMatch: r.judgement.signal === k['예상 신호등'],
      reasonExpected: k['판정 사유'], fields });
  }
  const n = rows.length;
  const signalOk = rows.filter((x) => x.signalMatch).length;
  const fieldTotal = n * REQUIRED.length;
  const fieldOk = rows.reduce((s, x) => s + Object.values(x.fields).filter((f) => f.result === '일치').length, 0);
  const perField = Object.fromEntries(REQUIRED.map((f) => [f, rows.filter((x) => x.fields[f].result === '일치').length]));
  return { rows, total: n, signalOk, signalRate: n ? signalOk / n : 0, fieldOk, fieldTotal, fieldRate: fieldTotal ? fieldOk / fieldTotal : 0, perField };
}

function styleHeader(ws) {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3C4043' } };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  row.height = 30;
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
}
function paintSignal(cell, signal) {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[signal] || 'FFFFFFFF' } };
  cell.font = { bold: true, color: { argb: FONT[signal] || 'FF000000' } };
  cell.alignment = { horizontal: 'center', vertical: 'top' };
}
const wrap = (ws) => ws.eachRow((row, n) => { if (n > 1) row.alignment = { ...row.alignment, wrapText: true, vertical: 'top' }; });

async function buildWorkbook(state) {
  const results = state.results || [];
  const analyzed = results.filter((r) => !r.excluded && r.judgement).sort((a, b) => a.id.localeCompare(b.id));
  const excluded = results.filter((r) => r.excluded);
  const cmp = await compareAll(results);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'n8n 고객 문의 자동 분석 프로토타입';
  wb.created = new Date();

  // 1) 요약
  const s0 = wb.addWorksheet('요약');
  const cnt = (sig) => analyzed.filter((r) => r.judgement.signal === sig).length;
  const engine = analyzed[0] ? `${analyzed[0].analysisMeta.engine} (${analyzed[0].analysisMeta.model})` : '-';
  [
    ['고객 문의 메일 자동 분석 — 테스트 결과'],
    [],
    ['실행 시각', state.run && state.run.finishedAt ? new Date(state.run.finishedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-'],
    ['n8n 실행 ID', (state.run && state.run.executionId) || '-'],
    ['분석 엔진', engine],
    ['수신 메일', analyzed.length + excluded.length],
    ['1차 정제 제외 (빈 메일·중복)', excluded.length],
    ['AI 분석 대상', analyzed.length],
    ['🟢 초록', cnt('초록')],
    ['🟡 노랑 (고객 정보 확인 요청)', cnt('노랑')],
    ['🔴 빨강 (첨부 재전송 요청)', cnt('빨강')],
    [],
    ['정답표 비교 — 신호등 일치', `${cmp.signalOk} / ${cmp.total} (${(cmp.signalRate * 100).toFixed(1)}%)`],
    ['정답표 비교 — 필수값 7개 일치', `${cmp.fieldOk} / ${cmp.fieldTotal} (${(cmp.fieldRate * 100).toFixed(1)}%)`],
    ...Object.entries(cmp.perField).map(([f, v]) => [`  · ${f}`, `${v} / ${cmp.total}`]),
  ].forEach((r) => s0.addRow(r));
  s0.getCell('A1').font = { bold: true, size: 14 };
  s0.getColumn(1).width = 36; s0.getColumn(2).width = 48;

  // 오늘(xlsx 작성일, KST) 기준 D-day — 파일은 작성 후 바뀌지 않으므로 기준일을 열 제목에 적는다
  const todayKst = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const ddayFromToday = (r) => {
    const p = r.judgement.priority;
    let due = p.dueDate;
    if (!due && p.dday != null && r.receivedAt && !(p.dueType === '상대' || p.dueType === '없음' || 'confirmed' in p)) { const d = new Date(r.receivedAt.slice(0, 10) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + p.dday); due = d.toISOString().slice(0, 10); }
    if (!due) return '-';
    const n = Math.round((Date.parse(due + 'T00:00:00Z') - Date.parse(todayKst + 'T00:00:00Z')) / 86400000);
    return n > 0 ? `D-${n}` : n === 0 ? 'D-Day' : `D+${-n} (지남)`;
  };

  // 발송 시각 칸: 실제로 SMTP가 받아 준 시각(deliveredAt)만 적는다. 처리 시각(sentAt)은 발송 시각이 아니다
  const kst = (t) => new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
  const sentCell = (x, pending) => (!x ? pending : x.deliveredAt ? kst(x.deliveredAt)
    : x.notSentReason ? `미발송(${x.notSentReason})` : x.sentAt ? '미발송(실제 발송 기록 없음)' : pending);

  // 2) 결과 (메일별 3줄 요약 + 추출값)
  const s1 = wb.addWorksheet('결과');
  s1.columns = [
    { header: 'ID', key: 'id', width: 6 }, { header: '신호등', key: 'signal', width: 8 },
    { header: '판정 사유', key: 'reason', width: 36 }, { header: '우선순위', key: 'priority', width: 14 },
    { header: '우선순위 근거', key: 'pbasis', width: 32 },
    { header: `D-day (${todayKst} 기준)`, key: 'today', width: 14 },
    { header: 'AI 요약 3줄', key: 'summary', width: 60 },
    ...FIELDS.map((f) => ({ header: REQUIRED.includes(f) ? f + '*' : f, key: f, width: ['기타 정보', '사용감', '색상', '효능 효과'].includes(f) ? 34 : 18 })),
    { header: '초안 종류', key: 'draft', width: 20 }, { header: '알림 수신자', key: 'to', width: 22 },
    { header: '언어', key: 'lang', width: 8 }, { header: '첨부 스캔', key: 'attach', width: 30 },
    { header: '고객 구분', key: 'cust', width: 24 }, { header: '고객 구분 근거', key: 'custBasis', width: 40 },
    { header: '영업 자동 알림 발송 시각', key: 'alert', width: 24 },
  ];
  for (const r of analyzed) {
    const row = s1.addRow({
      id: r.id, signal: r.judgement.signal, reason: r.judgement.reasons.join('\n'),
      priority: r.judgement.priority.level, pbasis: r.judgement.priority.basis, today: ddayFromToday(r),
      summary: r.summary.map((x, i) => `${i + 1}. ${x}`).join('\n'),
      ...Object.fromEntries(FIELDS.map((f) => [f, (r.extracted || {})[f] || ''])),
      draft: r.draft && r.draft.kind, to: r.notification ? r.notification.to.map((t) => `${t.name} (${t.role})`).join(', ') : '',
      lang: r.language && r.language.name, attach: r.attachmentScan && r.attachmentScan.summary,
      cust: r.customer ? (r.customer.projectCode ? `${r.customer.status} (${r.customer.projectCode})` : r.customer.status) : '',
      custBasis: r.customer ? r.customer.basis : '',
      alert: sentCell(r.salesAlert, '미발송(알림 기록 없음)'),
    });
    paintSignal(row.getCell('signal'), r.judgement.signal);
    FIELDS.forEach((f) => { if (REQUIRED.includes(f) && missingLike((r.extracted || {})[f])) row.getCell(f).font = { color: { argb: 'FFC5221F' }, bold: true }; });
  }
  styleHeader(s1); wrap(s1);

  // 3) 3줄 요약 (보기 편한 별도 시트)
  const s2 = wb.addWorksheet('3줄 요약');
  s2.columns = [{ header: 'ID', key: 'id', width: 6 }, { header: '신호등', key: 's', width: 8 }, { header: '고객사', key: 'c', width: 18 },
    { header: '문의유형', key: 't', width: 10 }, { header: '요약 1 (유형·고객사·품목)', key: 'a', width: 46 },
    { header: '요약 2 (주요 요구사항)', key: 'b', width: 70 }, { header: '요약 3 (일정·특이사항)', key: 'd', width: 50 }];
  for (const r of analyzed) {
    const row = s2.addRow({ id: r.id, s: r.judgement.signal, c: (r.extracted || {})['고객사명'], t: (r.extracted || {})['문의유형'], a: r.summary[0], b: r.summary[1], d: r.summary[2] });
    paintSignal(row.getCell('s'), r.judgement.signal);
  }
  styleHeader(s2); wrap(s2);

  // 4) 정답 비교
  const s3 = wb.addWorksheet('정답비교');
  s3.columns = [{ header: 'ID', key: 'id', width: 6 }, { header: '신호등(결과)', key: 'g', width: 11 }, { header: '신호등(정답)', key: 'e', width: 11 },
    { header: '신호등 일치', key: 'm', width: 10 }, { header: '정답 판정 사유', key: 'r', width: 36 },
    ...REQUIRED.flatMap((f) => [{ header: `${f} (결과)`, key: f + '_g', width: 20 }, { header: `${f} (정답)`, key: f + '_e', width: 20 }, { header: `${f} 일치`, key: f + '_m', width: 8 }])];
  for (const x of cmp.rows) {
    const row = s3.addRow({ id: x.id, g: x.signalGot, e: x.signalExpected, m: x.signalMatch ? 'O' : 'X', r: x.reasonExpected,
      ...Object.fromEntries(REQUIRED.flatMap((f) => [[f + '_g', x.fields[f].got], [f + '_e', x.fields[f].expected], [f + '_m', x.fields[f].result === '일치' ? 'O' : 'X']])) });
    paintSignal(row.getCell('g'), x.signalGot); paintSignal(row.getCell('e'), x.signalExpected);
    row.eachCell((c) => { if (c.value === 'X') c.font = { bold: true, color: { argb: 'FFC5221F' } }; if (c.value === 'O') c.font = { color: { argb: 'FF1E8E3E' } }; });
  }
  styleHeader(s3); wrap(s3);

  // 5) 초안
  const s4 = wb.addWorksheet('초안');
  s4.columns = [{ header: 'ID', key: 'id', width: 6 }, { header: '신호등', key: 's', width: 8 }, { header: '초안 종류', key: 'k', width: 20 },
    { header: '영업 검토 상태', key: 'st', width: 14 },
    { header: '받는 사람', key: 'to', width: 30 }, { header: '제목', key: 'sub', width: 44 }, { header: '본문 (한국어)', key: 'ko', width: 70 },
    { header: '고객 발송용 영문 초안', key: 'en', width: 70 }, { header: '실제 발송본 (영업 수정 반영)', key: 'sent', width: 70 }];
  for (const r of analyzed) {
    const d = r.draft || {}; const rv = r.review || {};
    const to = d.to || (r.notification ? r.notification.to.map((t) => t.email).join(', ') : '');
    const row = s4.addRow({ id: r.id, s: r.judgement.signal, k: d.kind, st: rv.status || '', to, sub: d.subject, ko: d.bodyKo, en: d.bodyCustomer || '',
      sent: rv.sent ? `[${rv.sent.subject}]\n${rv.sent.body}` : '' });
    paintSignal(row.getCell('s'), r.judgement.signal);
    // 초록 + 희망 일정 불명확: 고객 날짜 확인 회신 초안을 한 줄 더
    if (r.dateDraft) {
      const dd = r.dateDraft; const dr = rv.dateReply || {};
      const row2 = s4.addRow({ id: r.id, s: r.judgement.signal, k: dd.kind, st: dr.status || '', to: dd.to, sub: dd.subject, ko: dd.bodyKo, en: dd.bodyCustomer || '',
        sent: dr.sent ? `[${dr.sent.subject}]\n${dr.sent.body}` : '' });
      paintSignal(row2.getCell('s'), r.judgement.signal);
    }
  }
  styleHeader(s4); wrap(s4);

  // 6) 알림 발송 로그
  const s5 = wb.addWorksheet('알림 발송 로그');
  s5.columns = [{ header: 'ID', key: 'id', width: 6 }, { header: '받는 사람', key: 'to', width: 34 }, { header: '참조', key: 'cc', width: 34 },
    { header: '제목', key: 'sub', width: 60 }, { header: '발송 시각', key: 't', width: 22 }, { header: '발송 방식', key: 'd', width: 40 }];
  const who = (list) => (list || []).map((t) => `${t.name} <${t.email}>`).join(', ');
  for (const r of analyzed) {
    // 영업 자동 알림 (분석 직후, 세 색 모두) — 노랑·빨강은 아래 검토 요청과 같은 메일이라 한 줄로 적는다
    const a = r.salesAlert;
    if (a && !(r.review && r.review.type === '고객 회신')) s5.addRow({ id: r.id, to: who(a.to), cc: '', sub: a.subject, t: sentCell(a, '미발송'), d: a.delivery });
    if (!r.notification) continue;
    const n = r.notification;
    s5.addRow({ id: r.id, to: who(n.to), cc: who(n.cc), sub: n.subject, t: sentCell(n, '미전달 (승인 대기)'), d: n.delivery });
  }
  styleHeader(s5); wrap(s5);

  // 7) 1차 정제 결과
  const s6 = wb.addWorksheet('1차 정제');
  s6.columns = [{ header: 'ID', key: 'id', width: 6 }, { header: '처리', key: 's', width: 12 }, { header: '사유', key: 'r', width: 50 },
    { header: '제목', key: 'sub', width: 40 }, { header: '보낸 사람', key: 'f', width: 36 }, { header: '수신일시(KST)', key: 't', width: 18 }];
  for (const r of [...results].sort((a, b) => a.id.localeCompare(b.id))) {
    const row = s6.addRow({ id: r.id, s: r.cleanse ? r.cleanse.status : '', r: r.cleanse ? r.cleanse.reason : '', sub: r.subject || '(제목 없음)',
      f: r.from ? r.from.raw || r.from.email : '', t: r.receivedAt });
    if (r.excluded) paintSignal(row.getCell('s'), '제외');
  }
  styleHeader(s6); wrap(s6);

  return { wb, cmp };
}

module.exports = { buildWorkbook, compareAll, loadAnswerKey, FIELDS, REQUIRED };

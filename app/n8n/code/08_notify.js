// [담당자 알림 생성] 수신자 라우팅 + 알림 메일(HTML) 생성 + 영업 검토 상태(review)
//  초록 (담당자 전달): 문의유형별 담당자 (제형 개발 → 이수민, 용기 소싱 → 한서진,
//        혼합 → 이수민 받는 사람 + 한서진 참조). 영업 담당자는 참조하지 않는다.
//        → '전달 승인' / '승인 대기'. 영업 담당자가 [승인·전달] 또는 [수정 후 전달]해야 전달된다. 자동 전달 없음.
//        (희망 일정이 상대 표현·미정이거나 내용물 미정 용기 선검토여도 초록은 항상 담당자 전달 승인)
//  노랑·빨강 (고객 회신): 영업 담당자(김지훈)에게만 — 고객 회신 초안 검토 요청
//        → '고객 회신' / '승인 대기'. 영업 담당자가 [승인·전송] 또는 [수정 후 전송]해야 고객에게 간다.
//  알림 메일 본문: 신호등 + AI 3줄 요약 (우선순위는 넣지 않음 — 2026-12-07) + (노랑·빨강) 회신 초안 + 메일 원문 + 원본 첨부. 추출값 표는 넣지 않는다.
//  영업 자동 알림(salesAlert, 2026-12-10 결정): 세 색 모두 분석 직후 영업 담당자에게 메일로 보낸다 (n8n '영업 자동 알림 (SMTP)').
//        단, 실제 메일함(IMAP) 수신 메일만 보낸다. 테스트 세트 실행 결과는 salesAlert를 남기되 미발송(테스트 실행 — 알림 생략)으로 기록.
//        본문은 위와 같고, 머리에 우선순위와 웹 메일함 바로가기를 더한다. 담당자 전달·고객 회신은 여전히 영업 승인 후에만 나간다.
//  기록 필드: sentAt = 알림을 만든(처리한) 시각 — 화면 호환용 이름이며 실제 발송 시각이 아니다.
//            실제 발송 여부·시각은 delivered·deliveredAt (12_sales_alert.js·보조 서버가 SMTP 결과로 채움)
// 메일 클라이언트는 JS가 동작하지 않으므로 번역은 <details> 접기/펼치기로 넣는다.
// 모드: Run Once for All Items

const STAFF = {
  // 코드에는 가상 주소만 둔다. 실제 수신 주소는 발송할 때 .env에서 읽는다 (영업: SALES_STAFF_EMAIL, 없으면 SMTP_USER / 제형·용기: FORMULA·CONTAINER_STAFF_EMAIL)
  sales: { id: 'S01', name: '김지훈', role: '영업 담당자', email: 'jihoon.kim@kolmar-test.example' },
  formula: { id: 'S02', name: '이수민', role: '제형 개발 담당자', email: 'sumin.lee@kolmar-test.example' },
  container: { id: 'S03', name: '한서진', role: '용기 소싱 담당자', email: 'seojin.han@kolmar-test.example' },
};
const COLOR = { '초록': ['#1e8e3e', '#e6f4ea'], '노랑': ['#b06000', '#fef7e0'], '빨강': ['#c5221f', '#fce8e6'] };
const PCOLOR = { '긴급': '#c5221f', '보통': '#b06000', '여유': '#1e8e3e' };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nl = (s) => esc(s).replace(/\n/g, '<br>');

// 알림을 만드는 날(KST) 기준 D-day. 메일은 보낸 뒤 바뀌지 않으므로 기준일을 함께 적는다.
function todayDday(p) {
  if (!p.dueDate) return '';
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const n = Math.round((Date.parse(p.dueDate + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
  const label = n > 0 ? `D-${n}` : n === 0 ? 'D-Day' : `D+${-n} (요구일 지남)`;
  return `<br><b style="color:${n < 0 ? '#c5221f' : '#202124'}">오늘(${today}) 기준 ${label}</b>`;
}

// 메일 프로그램에서도 열리도록 보조 서버 주소(PUBLIC_BASE_URL)를 붙인 절대 링크. 없으면(로컬 시험) 상대 링크
const base = (m) => String(m.publicBase || '').replace(/\/+$/, '');
function html(m, to, heading, alert) {
  const j = m.judgement; const e = m.extracted || {}; const d = m.draft;
  const [fg, bg] = COLOR[j.signal] || ['#555', '#eee'];
  const pc = PCOLOR[j.priority.level] || '#5f6368';
  // 첨부: 고객이 보낸 원본 파일을 그대로 함께 전달한다 (운영: 메일 첨부 / 프로토타입: 보조 서버 파일 링크, 이미지는 미리보기)
  const scanRes = m.attachmentScan.results || [];
  const attach = (m.attachments || []).map((a, i) => {
    const s = scanRes[i] || {}; const okFile = s.status === '정상';
    const href = `${base(m)}/api/attachment/${encodeURIComponent(a.storedFile)}`;
    const img = okFile && a.hasImage ? `<div style="margin-top:6px"><img src="${href}" alt="" style="max-width:320px;max-height:240px;border:1px solid #e0e0e0;border-radius:6px"></div>` : '';
    return `<li style="margin-bottom:6px">📎 <a href="${href}" target="_blank" style="color:#1a73e8">${esc(a.name)}</a> <span style="color:#5f6368">(${(a.size / 1024).toFixed(0)}KB)</span>${okFile ? '' : ` — <b style="color:#c5221f">열람 불가: ${esc(s.issue || s.status)}</b>`}${img}</li>`;
  }).join('');
  const tr = m.analysis && m.analysis.translation_ko;
  const translation = m.language.needsTranslation
    ? (tr && (tr.body || tr.subject)
      ? `<h3 style="margin:24px 0 8px;font-size:15px">🌐 한국어 번역 (AI)</h3><div style="padding:12px;background:#eef3fe;border-radius:8px;font-size:13px">${tr.subject ? `<b>${esc(tr.subject)}</b><br><br>` : ''}${nl(tr.body || '')}</div>`
      : '<p style="color:#5f6368;font-size:12px">※ 번역은 OpenAI 분석 모드에서 제공됩니다.</p>')
    : '';
  const custBlock = (cd, label) => (!cd || !cd.to ? '' : `
    <h3 style="margin:24px 0 8px;font-size:15px">✉️ ${label} (${esc(cd.kind)}) — 영업 담당자 승인 대기 · [승인·전송] 또는 [수정 후 전송]</h3>
    <div style="border:1px dashed #9aa0a6;border-radius:8px;padding:12px;background:#fff">
      <div style="font-size:12px;color:#5f6368">받는 사람: ${esc(cd.to)}<br>제목: ${esc(cd.subject)}</div><hr style="border:none;border-top:1px solid #eee">
      <div style="white-space:normal">${nl(cd.bodyKo)}</div>
      ${cd.bodyCustomer ? `<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;color:#5f6368">고객 발송용 영문 초안</summary><div>${nl(cd.bodyCustomer)}</div></details>` : ''}
    </div>`);
  // 담당자 전달 요약은 이 메일 자체이므로 초안 블록을 붙이지 않는다
  const draftBlock = d.kind === '담당자 전달 요약' ? '' : custBlock(d, '고객 회신 초안');
  return `<div style="font-family:'Malgun Gothic',Apple SD Gothic Neo,sans-serif;font-size:14px;color:#202124;max-width:760px">
  <div style="padding:14px 16px;border-radius:8px;background:${bg};border-left:6px solid ${fg}">
    <div style="font-size:12px;color:#5f6368">고객 문의 자동 분석 알림 · ${to.map((t) => `${esc(t.name)}님 (${esc(t.role)})`).join(', ')}</div>
    <div style="font-size:18px;font-weight:700;margin-top:4px">${esc(heading)}</div>
    <div style="margin-top:8px">
      <span style="display:inline-block;padding:2px 10px;border-radius:12px;background:${fg};color:#fff;font-weight:700">● ${esc(j.signal)}</span>
      <span style="display:inline-block;padding:2px 10px;border-radius:12px;background:#f1f3f4;margin-left:6px">${esc(e['문의유형'] || '')}</span>
      ${m.customer ? `<span style="display:inline-block;padding:2px 10px;border-radius:12px;background:#eef3fe;color:#2a40a8;font-weight:700;margin-left:6px">👤 ${esc(m.customer.projectCode ? `${m.customer.status} (${m.customer.projectCode})` : m.customer.status)}</span>` : ''}
    </div>
    <div style="font-size:12px;color:#5f6368;margin-top:6px">판정 사유: ${esc(j.reasons.join(' / '))}${m.customer ? `<br>고객 구분 근거: ${esc(m.customer.basis)}` : ''}</div>
    ${alert ? `<div style="font-size:13px;margin-top:8px">우선순위: <b style="color:${pc}">${esc(j.priority.level)}</b> <span style="color:#5f6368">(${esc(j.priority.basis || '')})</span>${todayDday(j.priority)}</div>
    <div style="margin-top:10px;font-size:13px"><b>${esc(alert.action)}</b> — <a href="${base(m)}/#S01/inbox/${encodeURIComponent(m.id)}" style="color:#1a73e8;font-weight:700">웹 메일함에서 열기 →</a></div>` : ''}
  </div>
  <h3 style="margin:20px 0 8px;font-size:15px">📝 요약 3줄</h3>
  <ol style="margin:0;padding-left:20px;line-height:1.7">${m.summary.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
  ${draftBlock}
  <h3 style="margin:24px 0 8px;font-size:15px">📨 메일 원문 ${m.language.needsTranslation ? `(${esc(m.language.name)})` : ''}</h3>
  <div style="padding:12px;background:#f8f9fa;border-radius:8px;font-size:13px">
    <div style="color:#5f6368">제목: ${esc(m.subject || '(제목 없음)')}<br>보낸 사람: ${esc(m.from.raw || m.from.email)}<br>보낸 날짜: ${esc(m.dateRaw)} → 수신(KST) ${esc(m.receivedAt)}<br>첨부: ${esc((m.declaredAttachments || []).join(', ') || '없음')}</div>
    <hr style="border:none;border-top:1px solid #e0e0e0">${nl(m.body || '(본문 없음)')}
  </div>
  ${translation}
  ${attach ? `<h3 style="margin:24px 0 8px;font-size:15px">📎 첨부파일 (고객이 보낸 원본)</h3><ul style="margin:0;padding-left:20px;list-style:none">${attach}</ul>` : ''}
  <p style="font-size:11px;color:#9aa0a6;margin-top:20px">이 메일은 n8n 고객 문의 자동 분석 워크플로우가 생성했습니다. 분석 엔진: ${esc(m.analysisMeta.engine)} (${esc(m.analysisMeta.model)})</p>
</div>`;
}

return $input.all().map((it) => {
  const m = it.json;
  const j = m.judgement; const e = m.extracted || {};
  // 혼합 문의(제형 개발 + 용기 소싱)는 두 담당자를 모두 포함한다
  const type = e['문의유형'] || '';
  const mixed = type.includes('제형 개발') && type.includes('용기 소싱');
  const typeStaff = mixed ? [STAFF.formula, STAFF.container] : type === '용기 소싱' ? [STAFF.container] : [STAFF.formula];
  // 신호등 ↔ 행동 1:1 일관화: 초록 = 담당자 전달 승인, 노랑·빨강 = 고객 회신 승인
  const forward = !!(m.extracted && j.signal === '초록' && m.draft && m.draft.kind === '담당자 전달 요약');
  // 수신자 (2026-12-04 사용자 결정): 담당자 전달에는 영업 담당자를 참조하지 않는다.
  //  참조는 혼합 문의일 때만 — 제형 개발 담당자에게 보내면서 용기 소싱 담당자를 참조
  //  영업 담당자 검토 요청(노랑·빨강 고객 회신)은 영업 담당자에게만 (담당자 참조 없음)
  let to; let cc = [];
  if (forward) {
    to = mixed ? [STAFF.formula] : typeStaff;
    if (mixed) cc = [STAFF.container];
  } else {
    to = [STAFF.sales];
  }
  // 제목은 한국어로: 외국어 메일은 AI 번역 제목
  const tr = (m.analysis && m.analysis.translation_ko) || {};
  const subjKo = (m.language && m.language.needsTranslation && tr.subject ? tr.subject : m.subject || '').trim();
  const company = e['고객사명'] && !/^\(/.test(e['고객사명']) ? e['고객사명'] : (m.from.email || '');
  const heading = `${company} — ${subjKo || m.subjectTopic || '(제목 없음)'}`;
  // 알림 제목 템플릿
  //  초록(담당자 전달): 07_drafts.js의 담당자 전달 제목 그대로 — [고객사] 고객사로부터 문의유형 문의 요약 내용 전달드립니다 — 요지
  //  노랑·빨강(영업 담당자 검토 요청): [고객사] 고객사로부터 [문의유형] 문의 — 고객 회신 승인 요청 (신호등 · 회신 목적)
  const purpose = (m.draft && m.draft.kind || '').replace(/^고객사\s*/, '') || (j.signal === '노랑' ? '정보 확인 요청' : '첨부 재전송 요청');
  const typeOk = e['문의유형'] && !/^\(/.test(e['문의유형']) ? e['문의유형'] : '문의유형 확인 필요';
  const subject = forward && m.draft.subject
    ? m.draft.subject
    : `[${company}] 고객사로부터 [${typeOk}] 문의 — 고객 회신 승인 요청 (${j.signal} · ${purpose})`;
  const now = new Date().toISOString();
  const green = forward;
  // 모든 신호등이 '승인 대기'로 시작한다. 자동 전달·자동 발송 없음.
  //  초록: 담당자 전달 메일 → 영업 담당자가 [승인·전달] 또는 [수정 후 전달]을 눌러야 담당자에게 간다.
  //  노랑·빨강: 고객 회신 초안 → 영업 담당자가 [승인·전송] 또는 [수정 후 전송]을 눌러야 고객에게 간다.
  //            (영업 담당자에게 가는 검토 요청 알림은 내부 메일이라 바로 보낸다)
  // sentAt: 처리 시각(화면 호환). 노랑·빨강은 영업 담당자 검토 요청이라 만든 시각을 남기고, 실제 메일 발송 여부는 delivered·deliveredAt로 따로 기록한다
  const notification = {
    to, cc,
    from: 'n8n 문의 자동 분석 <inquiry-bot@kolmar-test.example>',
    subject,
    html: html(m, to, heading),
    // 고객이 보낸 원본 첨부를 그대로 함께 전달 (운영: 실제 파일 첨부)
    attachments: (m.attachments || []).map((a, i) => ({ name: a.name, storedFile: a.storedFile, size: a.size, ext: a.ext, status: ((m.attachmentScan.results || [])[i] || {}).status || '' })),
    createdAt: now,
    sentAt: green ? null : now,
    delivered: false, deliveredAt: null,
    delivery: green ? '영업 담당자 승인 대기 — 승인 전에는 전달되지 않음' : '영업 담당자 검토 요청 — 영업 자동 알림 메일로 전달 (결과는 salesAlert)',
  };
  // 영업 자동 알림: 세 색 모두 영업 담당자에게. 다음 노드(영업 자동 알림 SMTP)가 보내고 12_sales_alert.js가 결과를 기록한다
  const action = green ? '담당자 전달 승인이 필요합니다' : `고객 회신(${purpose}) 승인이 필요합니다`;
  const salesAlert = {
    to: [STAFF.sales],
    subject: `[문의 알림 · ${j.signal} · ${j.priority.level}] ${heading} — ${action.replace(/이 필요합니다$/, ' 필요')}`,
    html: html(m, [STAFF.sales], heading, { action }),
    createdAt: now, delivered: false, deliveredAt: null, delivery: '발송 전',
  };
  const review = green
    ? { type: '전달 승인', status: '승인 대기', approver: STAFF.sales }
    : { type: '고객 회신', status: '승인 대기', approver: STAFF.sales, to: m.draft && m.draft.to };
  return { json: { ...m, notification, review, salesAlert } };
});

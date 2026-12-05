// [초안 생성] 신호등별 초안
//  초록 → 담당자 전달용 요약 메일 초안. 단 희망 일정이 불명확하면 고객사 희망 일정 확인 요청 초안만 (담당자 전달 없음)
//  노랑 → 고객사 정보 확인 요청 초안 (누락 항목 + 희망 일정 확인)
//         단, 고객에게 물을 항목이 없으면(누락이 '묻지 않는 항목'뿐) 초록과 같이 처리
//  빨강 → 고객사 첨부 재전송 요청 초안 (+ 희망 일정 확인)
// 제목·본문은 한국어로 쓴다 (외국어 메일은 번역된 제목 사용). 외국어 메일은 고객 발송용 영문 본문을 참고용으로 함께 만든다.
// 고객 회신 초안은 영업 담당자가 승인·수정 후 발송한다.
// 모드: Run Once for All Items

const SALES = { name: '김지훈', nameEn: 'Jihoon Kim', team: '영업팀', email: 'kolmartest578@gmail.com' };
// 고객에게 물어볼 항목. null = 묻지 않음
//  - 이메일 제목: 제목이 없어도 본문으로 문의 요지를 알 수 있으므로 묻지 않는다
//  - 발신자명: 성함만 묻는다 (연락처는 묻지 않음)
const ASK_KO = {
  '발신자명': '담당자님 성함',
  '고객사명': '회사(브랜드)명',
  '이메일 제목': null,
  '문의유형': '의뢰 구분 (제형(내용물) 개발 / 용기 소싱 / 둘 다 중 해당 항목)',
  '제품 분류': '제품 품목 (예: 크림, 세럼, 토너, 바디로션 등)',
  '수신일시': null,
  '발신자 이메일': null,
};
const ASK_EN = {
  '발신자명': 'Your name',
  '고객사명': 'Your company / brand name',
  '문의유형': 'Request type (formula development, packaging sourcing, or both)',
  '제품 분류': 'Product category (e.g. cream, serum, toner, body lotion)',
};
const ok = (v) => v && !/^\(/.test(v);
// 항목이 하나면 '- ', 여러 개면 번호
const list = (xs) => (xs.length === 1 ? `- ${xs[0]}` : xs.map((x, i) => `${i + 1}. ${x}`).join('\n'));

function greetingKo(e) {
  const c = ok(e['고객사명']) ? e['고객사명'] + ' ' : '';
  const v = e['발신자명'] || '';
  // 부서 명의 메일 ("디자인기획팀 (담당자명 미기재)") → "디자인기획팀 담당자님"
  const n = !ok(v) ? '담당자님' : /담당자명 미기재/.test(v) ? v.replace(/\s*\(.*\)$/, '') + ' 담당자님' : v + '님';
  return `안녕하세요, ${c}${n}.`;
}
function greetingEn(e) { const v = e['발신자명'] || ''; return ok(v) && !/미기재/.test(v) ? `Dear ${v.replace(/\s*\(.*\)$/, '')},` : 'Dear Sir or Madam,'; }
const sigKo = `감사합니다.\n${SALES.name} 드림\n${SALES.team} | ${SALES.email}`;
const sigEn = `Best regards,\n${SALES.nameEn}\nSales Team | ${SALES.email}`;

return $input.all().map((it) => {
  const m = it.json;
  const e = m.extracted;
  const j = m.judgement;
  const foreign = m.language && m.language.needsTranslation;
  // 제목은 한국어로: 외국어 메일은 AI 번역 제목, 없으면 원제목
  const tr = (m.analysis && m.analysis.translation_ko) || {};
  const subjKo = (foreign && tr.subject ? tr.subject : m.subject || '').trim();
  // 고객 회신 본문에는 원 메일 제목을 넣지 않는다 (2026-12-04 사용자 결정)
  const topicKo = '보내주신 문의 메일';
  // ── 제목 템플릿 (2026-12-04 확정) ──
  //  담당자 전달: [고객사] 고객사로부터 [문의유형] 문의 전달드립니다
  //  고객 회신:   {회신 목적} 관련 회신드립니다
  //    (추가 정보 확인 요청 / 첨부파일 / 희망 일정 확인 / 문의 접수 확인)
  const typeOk = e && e['문의유형'] && !/^\(/.test(e['문의유형']) ? e['문의유형'] : '';
  const company = e && ok(e['고객사명']) ? e['고객사명'] : (m.from.email || '고객');
  const staffSubj = () => `[${company}] 고객사로부터 [${typeOk || '문의유형 확인 필요'}] 문의 전달드립니다`;
  const SUBJ = { '희망 일정 확인 요청': '희망 일정 확인', '추가 정보 확인 요청': '추가 정보 확인 요청', '문의 접수 확인': '문의 접수 확인', '첨부파일 재전송 요청': '첨부파일' };
  const reSubj = (purpose) => `${SUBJ[purpose] || purpose} 관련 회신드립니다`;

  // 희망 일정 확인 문구
  const dc = j.dateCheck || { need: false };
  const urgent = (j.priority.urgentExpressions || []).length;
  const dateAskKo = !dc.need ? null
    : dc.kind === '상대' ? `희망 일정: 말씀하신 "${dc.original}"의 정확한 날짜 (샘플·납기 희망일)`
      : urgent ? '희망 일정: 빠른 진행을 원하신다고 하셨는데, 샘플·납기 희망 날짜를 알려주시면 일정에 맞춰 검토하겠습니다'
        : '희망 일정 (샘플 또는 납기 희망 날짜)';
  const dateAskEn = !dc.need ? null
    : dc.kind === '상대' ? `Your exact target date (you mentioned "${dc.original}")` : 'Your target date for samples or delivery';

  let draft; let dateDraft = null;

  // 노랑: 고객에게 물을 항목 (일정 제외). 비어 있으면 고객에게 물을 것이 없으므로 초록처럼 담당자 전달로 간다
  const asksKo = []; const asksEn = [];
  if (e && j.signal === '노랑') {
    j.missing.forEach((k) => {
      let ko = ASK_KO[k]; let en = ASK_EN[k];
      const v = e[k] || '';
      if (k === '제품 분류') {
        const amb = v.match(/^\(모호:\s*(.+)\)$/);
        if (amb) { ko = `제품 품목 (${amb[1]} 중 진행하실 품목)`; en = `Product category (which of ${amb[1]} you will proceed with)`; }
        // 고객이 품목·내용물을 아직 정하지 않았다고 밝힌 경우(미정·논의 중·고민 중 등) 묻지 않는다
        if (/미정/.test(v) || j.productUndecided) ko = null;
      }
      if (ko) { asksKo.push(ko); asksEn.push(en || ko); }
    });
    if (j.attachmentMissing) {
      asksKo.push('본문에서 언급하신 첨부파일 (메일에 첨부되지 않은 상태로 수신되었습니다)');
      asksEn.push('The attachment mentioned in your email (it was not included when we received it)');
    }
  }
  const toStaff = e && (j.signal === '초록' || (j.signal === '노랑' && !asksKo.length));

  if (!e) {
    draft = { kind: '수동 확인', to: SALES.email, subject: `[수동 확인] ${m.subject || '(제목 없음)'}`, bodyKo: `AI 분석에 실패해 담당자 확인이 필요합니다.\n사유: ${j.reasons.join(' / ')}`, bodyCustomer: '' };
  } else if (toStaff && dc.need) {
    // 담당자 전달 대상이지만 희망 일정이 불명확: 고객사에 날짜를 확인하는 회신 초안만 만든다 (2026-12-04 사용자 결정)
    // 담당자 전달은 하지 않는다 — 고객이 날짜를 회신하면 새 메일로 들어와 다시 분석된다
    draft = {
      kind: '희망 일정 확인 요청',
      to: m.from.email,
      subject: reSubj('희망 일정 확인 요청'),
      bodyKo: `${greetingKo(e)}\n${SALES.team} ${SALES.name}입니다.\n\n${topicKo} 잘 받았습니다. 감사합니다.\n일정 검토를 위해 아래 내용을 확인 부탁드립니다.\n\n${list([dateAskKo])}\n\n확인해 주시는 대로 담당 부서에서 검토를 진행하겠습니다.\n\n${sigKo}`,
      bodyCustomer: foreign ? `${greetingEn(e)}\n\nThank you for your inquiry. To plan the schedule, could you please confirm the following?\n\n${list([dateAskEn])}\n\nOnce confirmed, our team will proceed with the review.\n\n${sigEn}` : '',
    };
  } else if (toStaff) {
    // 담당자 전달 요약 (초록, 또는 고객에게 물을 항목이 없는 노랑 — 예: 고객이 내용물 미정이라고 밝힘)
    // 노랑이면 미확정 항목을 담당자가 알 수 있게 함께 적는다
    const pending = j.signal === '노랑' ? `\n\n■ 미확정 항목 (고객에게 묻지 않음): ${j.missing.map((k) => `${k} ${e[k] || ''}`.trim()).join(', ')}` : '';
    draft = {
      kind: '담당자 전달 요약',
      to: '',
      subject: staffSubj(),
      bodyKo: `■ AI 요약 3줄\n${m.summary.map((s, i) => `${i + 1}. ${s}`).join('\n')}${pending}\n\n■ 우선순위: ${j.priority.level} — ${j.priority.basis}\n\n고객 메일 원문과 첨부파일은 아래에 함께 전달됩니다.`,
      bodyCustomer: '',
    };
  } else if (j.signal === '노랑') {
    if (dateAskKo) { asksKo.push(dateAskKo); asksEn.push(dateAskEn); }
    {
      draft = {
        kind: '고객사 정보 확인 요청',
        to: m.from.email,
        subject: reSubj('추가 정보 확인 요청'),
        bodyKo: `${greetingKo(e)}\n${SALES.team} ${SALES.name}입니다.\n\n${topicKo} 잘 받았습니다. 감사합니다.\n원활한 검토를 위해 아래 내용을 확인 부탁드립니다.\n\n${list(asksKo)}\n\n회신 주시는 대로 바로 검토를 진행하겠습니다.\n\n${sigKo}`,
        bodyCustomer: foreign ? `${greetingEn(e)}\n\nThank you for your inquiry. To review your request, could you please confirm the following?\n\n${list(asksEn)}\n\nWe will start the review as soon as we hear back from you.\n\n${sigEn}` : '',
      };
    }
  } else {
    // 파일별 '문제' 문장과 '요청' 문장을 나눠 둔다. 파일이 하나면 번호 없이 한 문단으로 쓰고(요청 중복 방지),
    // 여러 개면 파일별 문제·요청을 번호로 나열한 뒤 마무리 요청은 한 번만 쓴다.
    const bad = m.attachmentScan.results.filter((r) => r.status !== '정상');
    const kindOf = (r) => (r.issue === 'DRM 암호화' ? 'drm' : r.status === '잠금' ? 'lock' : 'broken');
    const KO = {
      drm: { problem: (n) => `「${n}」 파일에 DRM(문서 보안)이 적용되어 있어 열람할 수 없습니다.`, ask: 'DRM을 해제한 파일로 다시 보내주시면', short: 'DRM 적용 → DRM 해제본으로 보내주세요' },
      lock: { problem: (n) => `「${n}」 파일에 암호가 설정되어 있어 열람할 수 없습니다.`, ask: '암호를 별도 메일로 알려주시거나, 잠금을 해제한 파일로 다시 보내주시면', short: '암호 설정 → 암호를 별도 메일로 알려주시거나 잠금 해제본으로 보내주세요' },
      broken: { problem: (n) => `「${n}」 파일이 손상되어 열리지 않습니다.`, ask: '원본 파일을 다시 첨부해 보내주시면', short: '파일 손상 → 원본 파일을 다시 첨부해 주세요' },
    };
    const EN = {
      drm: { problem: (n) => `"${n}" is DRM-protected, so we are unable to open it.`, ask: 'resend a copy with the DRM protection removed', short: 'DRM-protected: please resend a copy without DRM' },
      lock: { problem: (n) => `"${n}" is password-protected, so we are unable to open it.`, ask: 'send us the password in a separate email, or resend an unlocked copy', short: 'password-protected: please send the password separately or an unlocked copy' },
      broken: { problem: (n) => `"${n}" appears to be corrupted and cannot be opened.`, ask: 'resend the original file', short: 'corrupted: please resend the original file' },
    };
    let fileKo; let fileEn;
    if (bad.length === 1) {
      const k = kindOf(bad[0]);
      fileKo = `다만 보내주신 ${KO[k].problem(bad[0].name)}\n번거로우시겠지만 ${KO[k].ask} 감사하겠습니다.`;
      fileEn = `Unfortunately, ${EN[k].problem(bad[0].name)} Could you please ${EN[k].ask}?`;
    } else {
      fileKo = `다만 보내주신 첨부파일 중 아래 파일을 열람할 수 없습니다.\n\n${list(bad.map((r) => `「${r.name}」 — ${KO[kindOf(r)].short}`))}\n\n번거로우시겠지만 확인 후 다시 보내주시면 감사하겠습니다.`;
      fileEn = `Unfortunately, we are unable to open the following attachments:\n\n${list(bad.map((r) => `"${r.name}" — ${EN[kindOf(r)].short}`))}\n\nCould you please check and resend them?`;
    }
    const dateKo = dateAskKo ? `\n\n아울러 일정 검토를 위해 아래 내용도 함께 알려주시면 감사하겠습니다.\n\n${list([dateAskKo])}` : '';
    const dateEn = dateAskEn ? `\n\nIn addition, could you please let us know the following?\n\n${list([dateAskEn])}` : '';
    draft = {
      kind: '고객사 첨부 재전송 요청',
      to: m.from.email,
      subject: reSubj('첨부파일 재전송 요청'),
      bodyKo: `${greetingKo(e)}\n${SALES.team} ${SALES.name}입니다.\n\n${topicKo} 잘 받았습니다. 감사합니다.\n${fileKo}${dateKo}\n\n파일을 확인하는 대로 바로 검토를 진행하겠습니다.\n\n${sigKo}`,
      bodyCustomer: foreign ? `${greetingEn(e)}\n\nThank you for your email. ${fileEn}${dateEn}\n\nWe will proceed with the review as soon as we receive the file.\n\n${sigEn}` : '',
    };
  }
  return { json: { ...m, draft, dateDraft } };
});

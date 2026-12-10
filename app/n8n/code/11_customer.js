// [고객 구분 판정] 신규 고객인지 기존 고객인지 n8n Data Table로 조회해 표시한다 (신호등·담당자 배정은 바꾸지 않음)
// 모드: Run Once for All Items
//  - 기존 고객: 확인된 고객 목록(kolmar_customers)에 회사 도메인 또는 회사명이 있음
//  - 재문의: 목록에는 없지만 이 메일보다 먼저 받은 다른 문의가 이력(kolmar_inquiry_history)이나 이번 실행에 있음
//  - 신규 고객 후보: 정상 조회했고 일치 0건
//  - 확인 필요: 고객사명도 회사 도메인도 없어 식별할 수 없거나, 테이블 조회 실패
// 같은 메일을 다시 분석해도 결과가 같도록, 이력은 '이 메일보다 먼저 받은 다른 메일'만 센다.

const PERSONAL = /^(gmail|naver|daum|hanmail|kakao|nate|outlook|hotmail|live|yahoo|icloud|me|qq|163|126|proton|protonmail)\./i;
const domainOf = (email) => String(email || '').toLowerCase().split('@')[1] || '';
const orgDomain = (email) => { const d = domainOf(email); return d && !PERSONAL.test(d) ? d : ''; };
// 회사명 비교용: 괄호 안 원문 병기·법인 표기·공백 제거 ("상하이메이옌화장품 (上海…)" → "상하이메이옌화장품")
const normCo = (s) => String(s || '').replace(/\([^)]*\)/g, '').replace(/주식회사|\(주\)|㈜|유한회사|co\.?,?\s*ltd\.?|inc\.?|gmbh|llc/gi, '').replace(/[\s.,·\-_'"]/g, '').toLowerCase();
const named = (s) => s && !/^\(/.test(String(s).trim());
// 프로젝트 코드 추출: 테이블의 projectCode 열을 최우선으로 쓰고, 없으면 note 앞/안의 [PRJ-...] 태그에서 추출한다
const projectCodeOf = (row) => {
  const direct = String((row && row.projectCode) || '').trim();
  if (direct) return direct;
  const m = String((row && row.note) || '').match(/\[(PRJ-[A-Z0-9-]+)\]/i);
  return m ? m[1].toUpperCase() : '';
};

const rowsOf = (node) => {
  try { return $(node).all().map((i) => i.json); } catch (e) { return null; }
};
const customers = rowsOf('고객 목록 조회');
const history = rowsOf('문의 이력 조회');
const lookupFailed = !customers || !history || [...customers, ...history].some((r) => r && r.error);
const custRows = (customers || []).filter((r) => r && (r.company || r.domain));
const histRows = (history || []).filter((r) => r && r.mailId);

const mails = $('초안 생성').all();
// 이번 실행의 메일도 이력처럼 본다 (같은 고객이 한 번에 두 통 보낸 경우). 같은 mailId가 DB 이력에도 있으면 중복 집계하지 않는다
const batch = mails.map(({ json: m }) => ({ mailId: m.id, receivedAt: m.receivedAt || '', email: (m.from && m.from.email) || '',
  domain: orgDomain(m.from && m.from.email), company: (m.extracted && m.extracted['고객사명']) || '' }));
const batchIds = new Set(batch.map((r) => r.mailId));
const allHistory = [...histRows.filter((r) => !batchIds.has(r.mailId)), ...batch];

return mails.map(({ json: m }) => {
  const email = (m.from && m.from.email) || '';
  const emailLc = email.toLowerCase();
  const dom = orgDomain(email);
  const company = (m.extracted && m.extracted['고객사명']) || '';
  const co = named(company) ? normCo(company) : '';
  let customer;

  if (lookupFailed) {
    customer = { status: '확인 필요', basis: '고객 테이블 조회 실패 — 영업 담당자가 고객 이력을 직접 확인' };
  } else if (!co && !dom) {
    customer = { status: '확인 필요', basis: '고객사명이 없고 개인 메일 주소라 고객을 식별할 수 없음' };
  } else {
    const hit = custRows.find((c) => (dom && String(c.domain || '').toLowerCase() === dom) || (co && normCo(c.company) === co));
    if (hit) {
      const code = projectCodeOf(hit);
      customer = { status: '기존 고객', ...(code ? { projectCode: code } : {}), basis: `확인된 고객 목록: ${hit.company}${hit.note ? ` (${hit.note})` : ''}` };
    } else {
      const same = (r) => r.mailId !== m.id && r.receivedAt && m.receivedAt && String(r.receivedAt) < String(m.receivedAt)
        && ((dom && String(r.domain || orgDomain(r.email)).toLowerCase() === dom) || (emailLc && String(r.email || '').toLowerCase() === emailLc) || (co && named(r.company) && normCo(r.company) === co));
      const prev = allHistory.filter(same).sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt)));
      customer = prev.length
        ? { status: '재문의', basis: `이전 문의 ${prev.length}건 (처음 ${prev[0].receivedAt}, ${prev[0].mailId})` }
        : { status: '신규 고객 후보', basis: `고객 목록·문의 이력에 일치 0건 (조회 기준: ${[co && `회사명 ${company}`, dom && `도메인 ${dom}`].filter(Boolean).join(', ')})` };
    }
  }
  // 문의 이력 테이블에 기록할 값 (다음 실행의 재문의 판정 근거)
  const historyRow = { mailId: m.id, receivedAt: m.receivedAt || '', company: named(company) ? company : '', email, domain: dom,
    inquiryType: (m.extracted && m.extracted['문의유형']) || '', customerStatus: customer.status };
  return { json: { ...m, customer, historyRow } };
});

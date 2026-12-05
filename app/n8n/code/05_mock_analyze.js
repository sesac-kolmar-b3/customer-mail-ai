// [대체 분석 (규칙 기반)] OPENAI_API_KEY가 없을 때 LLM 대신 키워드·패턴으로 같은 형식의 analysis를 만든다.
// 정확도는 LLM보다 낮다 (번역 불가, 외국어 추출 제한). 화면·흐름 시연용.
// 모드: Run Once for All Items

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const EN_MONTH = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const ES_MONTH = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };

function detectLang(t) {
  if (/[가-힣]/.test(t)) return 'ko';
  if (/[一-鿿]/.test(t)) return 'zh';
  if (/[ñ¿¡]|\b(para|nuestro|labial|estimado|gracias|saludo)\b/i.test(t)) return 'es';
  return 'en';
}

function field(text, labels) {
  for (const l of labels) {
    const re = new RegExp(`(?:^|\\n)\\s*[-•]?\\s*${l}\\s*(?:(?:[:：|]\\s*|\\s+:\\s*)([^\\n]*)|(?=\\n|$))`, 'i');
    const m = text.match(re);
    if (m) return clean((m[1] || '').replace(/^\|\s*/, '')); // 라벨만 있고 값이 빈 칸이면 ''
  }
  return null; // null = 라벨 없음, '' = 라벨은 있으나 비어 있음
}

function sentences(text, re, max = 2) {
  return text.split(/(?<=[.!?。])\s+|\n+/).map(clean).filter((s) => s && re.test(s)).slice(0, max).join(' ');
}

const LAST_DAY = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function firstFriday(y, m) { const d = new Date(Date.UTC(y, m - 1, 1)); while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1); return d; }
function nearestYear(base, m, d) { let y = base.getUTCFullYear(); if (Date.UTC(y, m - 1, d) < Date.UTC(y, base.getUTCMonth(), base.getUTCDate())) y += 1; return y; }

function findDueDate(text, receivedAt) {
  const base = new Date(Date.UTC(+receivedAt.slice(0, 4), +receivedAt.slice(5, 7) - 1, +receivedAt.slice(8, 10)));
  const lines = text.split('\n').filter((l) => !/의뢰일|작성|보낸 날짜|^\s*\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\s*$/.test(l));
  const t = lines.join('\n');
  let m;
  if ((m = t.match(/(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/))) return { type: '명시', original: m[0], normalized: `${m[1]}-${pad(m[2])}-${pad(m[3])}` };
  if ((m = t.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/))) return { type: '명시', original: m[0], normalized: `${m[1]}-${pad(m[2])}-${pad(m[3])}` };
  if ((m = t.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s*(\d{4})?/i))) {
    const mo = EN_MONTH[m[1].toLowerCase()]; const y = m[3] ? +m[3] : nearestYear(base, mo, +m[2]);
    return { type: '명시', original: m[0], normalized: `${y}-${pad(mo)}-${pad(m[2])}` };
  }
  if ((m = t.match(/(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+de\s+(\d{4}))?/i))) {
    const mo = ES_MONTH[m[2].toLowerCase()]; const y = m[3] ? +m[3] : nearestYear(base, mo, +m[1]);
    return { type: '명시', original: m[0], normalized: `${y}-${pad(mo)}-${pad(m[1])}` };
  }
  if ((m = t.match(/(\d{1,2})월\s*(\d{1,2})일/))) { const y = nearestYear(base, +m[1], +m[2]); return { type: '명시', original: m[0], normalized: `${y}-${pad(m[1])}-${pad(m[2])}` }; }
  if ((m = t.match(/(\d{1,2})월\s*(첫째\s*주|초|중순|말)/))) {
    const mo = +m[1]; const y = nearestYear(base, mo, 1 + (m[2] === '말' ? 27 : 0));
    let d;
    if (/첫째/.test(m[2])) d = firstFriday(y, mo).getUTCDate(); else if (m[2] === '초') d = 5; else if (m[2] === '중순') d = 15; else d = LAST_DAY(y, mo);
    return { type: '상대', original: m[0], normalized: `${y}-${pad(mo)}-${pad(d)}` };
  }
  const friday = (weeks) => { const d = new Date(base); d.setUTCDate(d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7) + 7 * weeks); return ymd(d); };
  if ((m = t.match(/다음\s*주\s*(중|까지|안)?/))) return { type: '상대', original: m[0], normalized: friday(1) };
  if ((m = t.match(/이번\s*주\s*(안|중|내)으?로?/))) return { type: '상대', original: m[0], normalized: friday(0) };
  if ((m = t.match(/추후\s*전달/) || t.match(/미정/) || t.match(/정해지지 않[았아]*/))) return { type: '없음', original: m[0], normalized: '' };
  return { type: '없음', original: '', normalized: '' };
}

const FORMS = [
  [/선크림|선케어|sun\s?cream|SPF/i, '선케어', '선크림'],
  [/립틴트|워터\s?틴트|lip\s?tint/i, '립 메이크업', '립틴트'],
  [/립밤|lip\s?balm/i, '립 메이크업', '립밤'],
  [/립\s?오일|aceite labial|lip\s?oil/i, '립 메이크업', '립오일'],
  [/클렌징\s?밤|cleansing balm/i, '클렌징', '클렌징밤'],
  [/쿠션/i, '베이스 메이크업', '쿠션'],
  [/바디\s?미스트|body mist/i, '바디', '바디미스트'],
  [/바디\s?버터|body butter/i, '바디', '바디버터'],
  [/쿨링\s?젤|젤\b|gel\b/i, '바디', '젤'],
  [/세럼|精华|serum/i, '스킨케어', '세럼'],
  [/에센스|essence/i, '스킨케어', '에센스'],
  [/토너\s?패드|패드/i, '스킨케어', '토너패드'],
  [/크림|cream/i, '스킨케어', '크림'],
  [/미스트|워터|mist/i, '스킨케어', '미스트(워터)'],
];
const MAJOR = { '스킨케어': '스킨케어', '바디케어': '바디', '바디': '바디', '메이크업': '메이크업', '선케어': '선케어', '헤어': '헤어' };

function findCategory(subject, text) {
  const formField = field(text, ['제품 분류', '제품분류']);
  if (formField === '' ) return '(누락)';
  if (/내용물[^\n.]{0,15}(확정\s*전|미정)/.test(text)) return '(누락: 내용물 미정)';
  // 후보가 여러 개이고 미정인 경우
  const forms = FORMS.filter(([re]) => re.test(text)).map((f) => f[2]);
  if (/갈지|중\s*미정|or\s|내부 논의/.test(text) && new Set(forms).size >= 2 && /미정|논의/.test(text)) {
    const two = [...new Set(forms)].filter((f) => f !== '미스트(워터)' || !forms.includes('바디미스트')).slice(0, 2).map((f) => f.replace('(워터)', ''));
    return `(모호: ${two.join(' / ')})`;
  }
  if (formField && formField.includes('/')) return formField; // 의뢰서에 "대분류 / 소분류"가 있으면 그대로
  const hit = FORMS.find(([re]) => re.test(`${subject}\n${text}`)); // 구체적 품목 우선 (FORMS 순서)
  let major = null;
  const exp = (formField || (text.match(/제품\s*분류(?:는|:)\s*([가-힣]+)/) || [])[1] || '');
  for (const k of Object.keys(MAJOR)) if (exp.includes(k)) { major = MAJOR[k]; break; }
  if (!hit) return major ? major : '(누락)';
  return `${major || hit[1]} / ${hit[2]}`;
}

function findInquiryType(subject, text) {
  const formType = field(text, ['의뢰 구분', '의뢰구분', '문의 유형']);
  if (formType === '') return '(누락)';
  const all = `${subject}\n${text}`;
  // 혼합 문의: 의뢰 구분 칸에 둘 다 표시했거나, 내용물과 용기를 '함께/모두' 요청한다고 명시한 경우만
  const MIXED = /(내용물|제형)[^.\n]{0,15}(와|과|및|하고|랑|,)\s*용기[^.\n]{0,20}(모두|함께|같이|둘 다|한꺼번에)|용기[^.\n]{0,15}(와|과|및|하고|랑|,)\s*(내용물|제형)[^.\n]{0,20}(모두|함께|같이|둘 다|한꺼번에)|(formula|formulation) and packaging|packaging and (formula|formulation)/i;
  if ((formType && /제형|내용물/.test(formType) && /용기/.test(formType)) || MIXED.test(all)) return '제형 개발 + 용기 소싱';
  let c = 0; let f = 0;
  c += (all.match(/용기\s*(소싱|견적|문의|사양|샘플|요청|를 찾|찾고|관련|도)|소싱|采购|瓶|packaging sourcing|container/gi) || []).length * 2;
  if (/용기/.test(subject)) c += 3;
  f += (all.match(/제형|내용물 개발|개발\s*(의뢰|문의|가능)|OEM|formula|develop|desarrollo|fabricaci[oó]n|브리프|세럼 개발/gi) || []).length * 2;
  if (/용기는\s*(자체|저희)|내용물만|packaging will be handled|envase lo gestionaremos|formula only/i.test(all)) f += 4;
  if (!c && !f) return '(누락)';
  return c > f ? '용기 소싱' : '제형 개발';
}

// 본문의 첫 자기소개 문장 ("안녕하세요" 인사말 제거)
function introLine(body) {
  const parts = body.split(/\n|(?<=[.!])\s+/).map((l) => l.replace(/^.*?안녕하세요[.,!]?\s*/, '').trim());
  return parts.find((l) => /입니다[.,]?$/.test(l) || /입니다[.,]\s/.test(l)) || '';
}

function findSender(from, body, attachText) {
  const n = clean(from.name);
  if (n && /[가-힣一-鿿]/.test(n)) return n;
  if (n && /^[A-Za-zÀ-ÿ'.-]+\s+[A-Za-zÀ-ÿ'.-]+/.test(n) && /[A-Z]/.test(n[0])) return n;
  const intro = introLine(body);
  const cands = [
    intro.match(/(?:^|\s)([가-힣]{2,4})입니다/),
    body.match(/(?:^|\s)([가-힣]{2,4})\s*드림\s*$/m),
    attachText.match(/담당자\s*\|\s*([가-힣]{2,4})/),
  ];
  for (const c of cands) if (c && !/(팀|부|실|사|측|기획|담당)$/.test(c[1])) return c[1];
  if (n) return `(확인 필요: ${n})`;
  return '(누락)';
}

function findCompany(subject, body, attachText, email) {
  let m;
  if ((m = subject.match(/^\s*\[([^\]]+)\]/))) return m[1].trim();
  if ((m = attachText.match(/회사명\s*\|\s*([^\n|]+)/))) return clean(m[1]);
  const intro = introLine(body);
  if ((m = intro.match(/^([가-힣A-Za-z&]{2,})\s+[가-힣]*팀입니다/))) return m[1];
  if ((m = intro.match(/^([가-힣A-Za-z&]{2,}),?\s+(?:[가-힣A-Za-z]+\s+){0,2}?[가-힣]{2,4}입니다/)) && !/^(저희|이번|제품)$/.test(m[1])) return m[1];
  if ((m = body.match(/([一-鿿]{2,}(?:有限公司|公司))/))) return m[1];
  if ((m = body.match(/\bat ([A-Z][\w&]*(?: [A-Z][\w&]*)*)/))) return m[1];
  if ((m = body.match(/\|\s*([A-Z][\w&]*(?: [A-Z][\w&]*)+)\s*$/m))) return m[1];
  return '(누락)';
}

const CERT = (t) => {
  const out = [];
  if (/비건|vegan/i.test(t)) out.push('비건');
  if (/할랄|halal/i.test(t)) out.push('할랄');
  if (/유기농|organic|COSMOS|천연/i.test(t)) out.push('천연유기농');
  if (!out.length) return '';
  return out.join(', ') + (/가능하면[^.\n]*인증|인증도 가능하면|받고 싶/.test(t) ? ' (희망)' : '');
};

return $input.all().map((it) => {
  const m = it.json;
  const okAttach = (m.attachments || []).filter((a, i) => ((m.attachmentScan || {}).results[i] || {}).status === '정상');
  const attachText = okAttach.map((a) => a.text || '').join('\n');
  const subject = m.subject || '';
  const text = `${m.body}\n${attachText}`;
  const lang = detectLang(`${subject}\n${m.body}`);

  const inquiry_type = findInquiryType(subject, text);
  const product_category = findCategory(subject, text);
  // 요구일자: 본문 우선, 본문에 없으면 첨부
  let due_date = findDueDate(`${subject}\n${m.body}`, m.receivedAt || '2026-01-01');
  if (due_date.type === '없음' && !due_date.original && attachText) due_date = findDueDate(attachText, m.receivedAt || '2026-01-01');
  const urgent = [...new Set((`${subject}\n${text}`.match(/급합니다|급해서|일정이 조금 급|최대한 빨리|최대한 빠르게|이번 주 안으로|ASAP|urgent(?:ly)?|urgente|尽快/gi) || []))];

  const product_name = field(text, ['제품명\\(가칭\\)', '제품명', '품목', '제품']) || '';
  const texture = field(text, ['사용감', '원하는 사용감', '제형/사용감']) || sentences(m.body, /사용감|발리|흡수|끈적|촉촉|보송|texture|textura|pegajos/i, 1);
  const color = field(text, ['색상', '캡 색상']) || sentences(m.body, /색상|색은|컬러(?!립)|톤(?!업)|color|colou?r|colores|tono|颜色|茶色/i, 1);
  const efficacy = field(text, ['효능 효과', '효능', '효능/컨셉']) || sentences(m.body, /효능|진정|보습|미백|claims|hidrataci/i, 1);
  const concept = field(text, ['컨셉']) || (m.body.match(/컨셉은\s*'?([^'.\n]+)'?/) || [, ''])[1];
  const vols = [...new Set((text.match(/\d+(?:\.\d+)?\s?(?:mL|ml|g|매)\b/g) || []).map((x) => x.replace(/\s/g, '')))];
  const qty = [...new Set((text.match(/[\d,]+\s?(?:개|pcs|个)|\d+천\s?개/g) || []))];
  const extras = [];
  if (vols.length) extras.push('용량 ' + vols.join('/'));
  if (qty.length) extras.push('수량 ' + qty.join('/'));
  if (/용기는\s*(자체|저희)|내용물만|packaging will be handled|envase lo gestionaremos/i.test(text)) extras.push('용기 자체 수급(내용물만)');
  const scent = field(text, ['향']) || (m.body.match(/향은\s*([^.,\n]+?)(?:으로|로|을|를|정도)/) || [, ''])[1];
  if (scent) extras.push('향: ' + clean(scent));

  const company = findCompany(subject, m.body, attachText, m.from.email);
  const sender_name = findSender(m.from, m.body, attachText);
  const scan = m.attachmentScan || {};
  const attachIssue = (scan.results || []).filter((r) => r.status !== '정상').map((r) => `${r.name} ${r.issue}`).join(', ');

  const dueText = due_date.type === '명시' ? due_date.normalized : due_date.type === '상대' ? `"${due_date.original}" (추정 ${due_date.normalized})` : '요구일자 없음';
  const req = [...new Set([texture, color, efficacy, extras.join(', ')].filter(Boolean))].join(' / ');
  const summary = [
    `[${inquiry_type}] ${company} · ${product_name || product_category}`,
    req ? (req.length > 140 ? req.slice(0, 140) + '…' : req) : '세부 요구사항 확인 필요',
    `일정: ${dueText}${urgent.length ? ` · 긴급 표현(${urgent.join(', ')})` : ''}${attachIssue ? ` · 첨부 문제: ${attachIssue}` : ''}`,
  ];

  const analysis = {
    language: lang,
    inquiry_type,
    sender_name,
    company,
    product_category,
    product_name: product_name.slice(0, 60),
    texture: (texture || '').slice(0, 120),
    color: (color || '').slice(0, 120),
    efficacy: (efficacy || '').slice(0, 120),
    concept: clean(concept).slice(0, 80),
    certification: CERT(text),
    other: extras.join(', '),
    due_date,
    urgent_expressions: urgent,
    attachment_mentioned: !!scan.mentionedButMissing || (m.attachments || []).length > 0,
    attachment_findings: attachIssue ? `첨부 열람 불가: ${attachIssue}` : (okAttach.length ? `첨부 ${okAttach.length}건 확인` : ''),
    summary,
    translation_ko: { subject: '', body: '' },
  };
  return { json: { ...m, analysis, analysisMeta: { engine: '규칙 기반 대체 분석', model: 'mock (OPENAI_API_KEY 없음)', usage: null, error: '' } } };
});

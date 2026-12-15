// [신호등·우선순위 판정] 규칙으로 최종 확정 (LLM 결과는 추출값으로만 사용)
// 빨강 > 노랑 > 초록 / 우선순위: 고객사 희망일까지 남은 일수(오늘 KST 기준 D-day) + 긴급 표현
// LLM 값 검증(규칙): 요구일자 원문이 메일에 실제로 있는지 · 일(日) 없는 날짜는 상대 표현 · 고객사명 괄호 표기가 메일에 있는지 ·
//                  요약 숫자가 원문에 있는지(참고 표시)
// 모드: Run Once for All Items

// '(제목 없음)'은 누락이 아니라 제목이 비어 있는 상태로 수신된 값이다 (메일 규격상 제목은 선택 항목)
const isMissing = (v) => !v || !String(v).trim() || (/^\(/.test(String(v).trim()) && String(v).trim() !== '(제목 없음)');
// 목록에 없는 언어도 번역 대상 (이름만 '외국어 (코드)'로 표시)
const LANG = { ko: '한국어', en: '영어', zh: '중국어', es: '스페인어', ja: '일본어', fr: '프랑스어', de: '독일어', vi: '베트남어', pt: '포르투갈어', it: '이탈리아어', id: '인도네시아어', ru: '러시아어', ar: '아랍어', th: '태국어', hi: '힌디어', he: '히브리어', el: '그리스어', xx: '외국어' };

const kstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
function dday(from, normalized) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized || '')) return null;
  return Math.round((Date.parse(normalized + 'T00:00:00Z') - Date.parse(from.slice(0, 10) + 'T00:00:00Z')) / 86400000);
}
const squash = (t) => String(t || '').toLowerCase().replace(/[\s"'“”‘’「」()（）]/g, '');
// 일(日)까지 적힌 날짜인지 (아니면 '12월 말', '다음 주 중'처럼 상대 표현)
const HAS_DAY = /\d{1,2}\s*일|\d{1,2}\s*日|\d{4}\s*[-./]\s*\d{1,2}\s*[-./]\s*\d{1,2}|\b\d{1,2}\s*[/.]\s*\d{1,2}\b|[A-Za-z]{3,}\.?\s+\d{1,2}(st|nd|rd|th)?\b|\b\d{1,2}(st|nd|rd|th)?\s+(of\s+)?[A-Za-z]{3,}|\d{1,2}\s+de\s+[a-z]+/i;
// 고객이 일정을 나중에 알려주겠다고 한 경우 → 날짜를 다시 묻지 않는다
const DEFERRED = /추후|나중에|따로\s*(말씀|알려|공유|전달)|별도로?\s*(말씀|안내|공유|전달|알려)|다시\s*(말씀|알려|공유|전달)|정해지면|확정되면|확정\s*후|later|will (let you know|share|confirm|inform|update)|to be confirmed|\bTBC\b|\bTBD\b|más adelante|le confirmaremos|稍后|另行|确定后/i;
// 시점이 들어 있는 표현인지 ("최대한 빨리", "ASAP"처럼 긴급 표현만 있으면 날짜가 아님)
const TIME_ANCHOR = /\d|주|월|月|초|말|중순|하순|상순|week|month|early|mid|end|late|january|february|march|april|may|june|july|august|september|october|november|december|semana|principios|mediados|finales|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|上旬|中旬|下旬/i;
// 업계 용어 통일 (요약·선택값): 자(jar) 형태 용기 → 단지형 용기
const GLOSSARY = [
  [/자\s*\(\s*jar\s*\)\s*(형태\s*)?(용기)?|\bjar\b\s*(형태\s*)?(용기)?|(?<![가-힣])자형?\s*형태\s*(의\s*)?(용기)?|(?<![가-힣])자형?\s*용기/gi, '단지형 용기'],
  [/(?<=[가-힣]\s)자(?=\s*\d|\s*$|\s*[,)])/g, '단지'], // "소프트 버터 자 100g" → "소프트 버터 단지 100g"
];
const gloss = (t) => GLOSSARY.reduce((s, [re, to]) => s.replace(re, to), String(t || ''));
// 요약에서 빼는 말: 첨부 유무(원문과 함께 전달됨), '없음' 나열, 줄 머리말
const tidySummary = (t) => gloss(t)
  .replace(/^\s*(주요\s*요구사항|요구사항|일정|요청\s*일정|특이사항)\s*[:：]\s*/, '')
  .replace(/(\s*[,·]\s*|\s+)?(첨부\s*(파일|이미지|자료)?\s*(없음|있음|포함|확인\s*필요)|긴급\s*표현\s*(없음|있음|포함))\.?/g, '')
  // 회신·검토 부탁 같은 인사성 문구 (모든 문의 메일에 있는 말이라 요약 정보가 아님)
  // 쉼표 구간 단위로: 구간 전체가 인사성 문구면 빼고, 구간 끝의 '회신 부탁드립니다'만 떼어 낸다
  // ("규제 검토 요청", "가능 여부 확인 요청"처럼 앞에 내용이 붙은 요청은 정보라서 남긴다)
  .split(/(\s*[,·]\s*)/)
  .reduce((out, tok, i, arr) => {
    if (i % 2) return out; // 구분자는 뒤 구간과 함께 처리
    const seg = /^(가능\s*여부\s*)?((회신|답변|연락)\s*(을\s*)?(부탁드립니다|부탁|요청|바랍니다|희망)|검토\s*(요청|부탁드립니다|부탁))\.?$/.test(tok.trim())
      ? '' : tok.replace(/\s*(가능\s*여부\s*)?(회신|답변|연락)\s*(을\s*)?(부탁드립니다|부탁|바랍니다)\.?$/, '');
    if (!seg.trim()) return out;
    return out + (out ? (arr[i - 1] || ', ') : '') + seg;
  }, '')
  .replace(/^[\s,·]+|\s*[,·]\s*$/g, '').trim();

// ── 원문 근거 없는 숫자 제거 ──
// 요약·추출값(선택 항목)에 들어간 숫자가 메일 본문·첨부에 없으면 그 구절을 지운다 (예: 본문에 없는 "샘플 수량 1개").
// 원문의 영어·스페인어 월 이름, 영어 수사(three), 한자 숫자(三), 고유어 수(세 개)도 숫자로 인정한다.
const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, twenty: 20, thirty: 30, fifty: 50, hundred: 100, thousand: 1000,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, diez: 10, cien: 100, mil: 1000 };
const HAN_NUM = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10, '百': 100, '千': 1000, '万': 10000 };
const KO_NUM = { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
const noComma = (t) => String(t || '').replace(/(\d),(?=\d{3})/g, '$1');
const numbersOf = (t) => (noComma(t).match(/\d+(?:\.\d+)?/g) || []).map((x) => String(+x));
const MONTH_WORDS = /^(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)$/;
function groundNumbers(text) {
  const set = new Set(numbersOf(text));
  set.months = new Set(); // 월 이름에서 나온 숫자 — '1월', '2027-01-15'처럼 월 자리에 있을 때만 근거로 인정 ("샘플 1개"의 1은 안 됨)
  (String(text).match(/[A-Za-zñ]+/g) || []).forEach((w) => { const k = w.toLowerCase(); const v = NUM_WORDS[k]; if (v) (MONTH_WORDS.test(k) ? set.months : set).add(String(v)); });
  (String(text).match(/[一二两三四五六七八九十百千万]/g) || []).forEach((c) => set.add(String(HAN_NUM[c])));
  (String(text).match(/(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(개|가지|종|번|차|병|박스|세트)/g) || []).forEach((x) => set.add(String(KO_NUM[x.replace(/\s*\S+$/, '').trim()] || KO_NUM[x.slice(0, 1)])));
  // 유럽식 천 단위 점(독일어 20.000 = 20,000)도 근거로 인정 — 요약에서는 한국식 쉼표로 바꿔 쓰므로
  (String(text).match(/\d{1,3}(?:\.\d{3})+(?![\d.])/g) || []).forEach((x) => set.add(String(+x.replace(/\./g, ''))));
  // 점 표기 날짜(2026.11.27, 2026. 11. 27 등)는 소수(2026.11)로만 잡히므로 연·월·일 숫자를 각각 근거 집합에 추가
  for (const dm of String(text).matchAll(/(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})\.?/g)) {
    const mo = +dm[2]; const dy = +dm[3];
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      set.add(String(+dm[1])); set.add(String(mo)); set.add(String(dy));
    }
  }
  for (const dm of String(text).matchAll(/(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})/g)) {
    const dy = +dm[1]; const mo = +dm[2];
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      set.add(String(dy)); set.add(String(mo)); set.add(String(+dm[3]));
    }
  }
  (noComma(text).match(/\d+(?:\.\d+)?\s*[천만]/g) || []).forEach((x) => { const n = parseFloat(x); set.add(String(n * (/천/.test(x) ? 1000 : 10000))); });
  return set;
}
// 쉼표·가운뎃점 구간 중 근거 없는 숫자가 든 구간을 뺀다 ("1,000원"의 쉼표는 구분자가 아님)
function dropUngrounded(text, nums, removed) {
  if (!text || /^\(/.test(text)) return text;
  const toks = String(text).split(/(\s*,\s*(?!\d{3}\b)|\s*·\s*|\s*;\s*)/);
  let out = '';
  for (let i = 0; i < toks.length; i += 2) {
    const seg = toks[i];
    // 월 자리 숫자(2027-01-15의 01, 1월의 1)는 월 이름 근거도 인정하고, 나머지 숫자는 원문 숫자로만 인정
    const months = nums.months || new Set(); const bad = [];
    const rest = noComma(seg)
      .replace(/(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})/g, (all, y, mo, d) => { [y, d].forEach((x) => { if (!nums.has(String(+x))) bad.push(x); }); if (!nums.has(String(+mo)) && !months.has(String(+mo))) bad.push(mo); return ' '; })
      .replace(/(\d{1,2})\s*월/g, (all, mo) => { if (!nums.has(String(+mo)) && !months.has(String(+mo))) bad.push(mo); return ' '; });
    bad.push(...numbersOf(rest).filter((n) => !nums.has(n)));
    if (bad.length) { removed.push(seg.trim()); continue; }
    if (seg.trim()) out += (out ? (toks[i - 1] || ', ') : '') + seg;
  }
  return out.replace(/^[\s,·;]+|[\s,·;]+$/g, '').trim();
}
// 자외선 차단 지수 같은 수치 사양은 요약에서 빠지면 안 된다
const SPEC_RE = /SPF\s*\d+\s*\+?|PA\s*\+{1,4}/gi;
// 제품 분류 허용 대분류 8종 및 알려진 동의어 정규화 (CA-060)
const ALLOWED_MAJOR_CATEGORIES = new Set([
  '스킨케어', '선케어', '클렌징', '바디', '헤어',
  '립 메이크업', '베이스 메이크업', '아이 메이크업',
]);
const MAJOR_CATEGORY_SYNONYMS = {
  '기초': '스킨케어',
  '기초화장품': '스킨케어',
  '기초케어': '스킨케어',
  '바디케어': '바디',
  '헤어케어': '헤어',
};
const SUMMARY_DATE_RE = /\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\s*월\s*(?:첫째\s*주|둘째\s*주|셋째\s*주|넷째\s*주|초|중순|하순|상순|말|중|내|안)|(?:이번|다음)\s*주/i;

// ── 날짜를 고객에게 묻지 않는 경우 ──
// ① 날짜가 '회신 기한'인 경우: "이번 주 안으로 회신 주시면", "다음 주 중 가능 여부부터 알려주시면" → 제품 일정이 아니라 콜마의 답변 기한
const REPLY_REQ = /(알려|회신|답변|답장|연락|안내|제안|공유)\s*(을\s*)?(해\s*)?(주시면|주세요|주십시오|부탁|바랍|주실|드려)|let us know|get back to|reply|respond|responde|avís|contést|回复|答复/i;
const MILESTONE = /샘플|납기|입고|출시|런칭|론칭|받(?:고|으면|을|아)|배송|납품|생산|발주|상담|미팅|sample|deliver|launch|ship|receive|meeting|muestra|entrega|lanzamiento|样品|交货|上市/i;
// ② 고객이 콜마에 가능 일정을 묻는 경우: 콜마가 일정을 정해 안내해야 하므로 날짜를 되묻지 않는다
// ("가능 여부 회신 부탁"은 제작 가능성 질문이지 일정 질문이 아니므로 제외)
const ASK_US_SCHEDULE = /(가능|소요|예상|진행)\s*(한\s*)?(일정|시기|기간|날짜)[^.\n。]{0,20}(알려|회신|답변|안내|공유|제안)|언제\s*(까지|쯤)?\s*(가능|받|진행)|리드\s*타임|lead\s*time|how long|when (can|could|would) you|earliest (date|possible)|plazo de entrega|多久|什么时候/i;

// 언어는 규칙으로 판정 (AI는 '한국어로 쓰라'는 지시 때문에 외국어 메일도 ko로 답하는 경우가 있음 → 번역 버튼이 사라짐)
function detectLang(t) {
  const s = String(t || '');
  const n = (re) => (s.match(re) || []).length;
  const ko = n(/[가-힣]/g); const kana = n(/[぀-ヿ]/g); const han = n(/[一-鿿]/g); const lat = n(/[A-Za-zÀ-ɏḀ-ỿ]/g);
  // 라틴·한중일 외 문자 (어떤 언어든 한국어가 아니면 번역 대상 — 아래 목록에 없는 문자도 '외국어'로 잡는다)
  const SCRIPTS = [['ru', /[Ѐ-ӿ]/g], ['ar', /[؀-ۿ]/g], ['th', /[฀-๿]/g], ['hi', /[ऀ-ॿ]/g], ['he', /[֐-׿]/g], ['el', /[Ͱ-Ͽ]/g]];
  const other = SCRIPTS.map(([c, re]) => [c, n(re)]).sort((a, b) => b[1] - a[1]);
  const rest = n(/[^\s\d\p{P}\p{S}가-힣぀-ヿ一-鿿A-Za-zÀ-ɏḀ-ỿ]/gu); // 그 밖의 문자(목록에 없는 문자 체계)
  const tot = ko + kana + han + lat + rest; if (!tot) return null;
  if (ko / tot >= 0.3) return 'ko';
  if (kana) return 'ja';
  if (han && han >= lat && han >= rest) return 'zh';
  if (rest > lat) return other[0][1] ? other[0][0] : 'xx';
  // 라틴 문자 언어: 전용 문자·기능어로 구분, 모르는 언어는 'en'으로 두고 AI 답(더 구체적)이 있으면 그걸 쓴다
  if (/[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ]/i.test(s)) return 'vi';
  if (/[äöüß]/i.test(s) && /\b(und|wir|sie|mit|für|bitte|danke|ihr|unser)/i.test(s)) return 'de';
  if (/[ãõ]/i.test(s) || /\b(obrigad[oa]|não|nós|gostaríamos|atenciosamente)\b/i.test(s)) return 'pt';
  if (/\b(grazie|vorremmo|siamo|cordiali saluti|buongiorno)\b/i.test(s)) return 'it';
  if (/\b(terima kasih|kami ingin|dengan hormat|salam)\b/i.test(s)) return 'id';
  // 프랑스어: 악센트 문자 + 프랑스어 전용 단어 (스페인어보다 먼저 — "de la" 같은 공통 기능어 때문에)
  if (/[éèêàç]/.test(s) && /\b(nous|vous|merci|bonjour|cordialement|avec)\b/i.test(s)) return 'fr';
  // 스페인어: 전용 문자(ñ ¿ ¡)가 있거나, 스페인어 기능어가 영어 기능어보다 많을 때 ("Los Angeles" 같은 고유명사 하나로는 판정하지 않음)
  const es = n(/\b(el|la|los|las|de|del|que|y|en|un|una|para|con|por|nuestr[oa]s?|queremos|somos|hola|gracias|saludos)\b/gi);
  const en = n(/\b(the|and|of|to|we|our|for|with|is|are|you|would|please|this|that)\b/gi);
  if (/[ñ¿¡]/.test(s) || es > en) return 'es';
  return 'en';
}
// 고객이 품목·내용물을 아직 정하지 않았다고 밝힌 문장 → 제품 분류를 고객에게 다시 묻지 않는다
const UNDECIDED = /미정|정해지지|결정되지|확정\s*전|확정되지|논의\s*중|고민\s*중|검토\s*중|갈지|undecided|not (yet )?(decided|confirmed|finalized)|por definir|未定/i;
const PRODUCT_WORD = /내용물|제품|품목|형태|타입|종류|제형|product|formula|contents|producto|产品/i;
// 용기를 고객이 직접 준비 → 내용물(제형) 개발 의뢰로 판단
const SELF_CONTAINER = /용기[는은]?\s*(자체|저희|직접|따로|별도)[^.\n]{0,8}(수급|준비|조달|진행|구매)|내용물\s*(개발)?만|packaging will be handled|formula only|envase lo gestionaremos|包材自备/i;
// 사람 이름 없이 부서 명의로 보낸 서명 (예: "베이프리 디자인기획팀입니다", "상품개발팀 드림")
// ('일부입니다'처럼 '부'로 끝나는 일반 단어를 피하려고 '부'는 사업부·구매부처럼 두 글자 이상 앞말이 있을 때만)
const DEPT_KO = /([가-힣A-Za-z&]*[가-힣](?:팀|본부|센터|그룹|연구소|[가-힣]{2}부|[가-힣]{2}실))\s*(?=입니다|드림|올림|일동|$)/m;
const DEPT_EN = /\b((?:[A-Z][a-z]+\s)*(?:Team|Department|Dept\.?))\b/;
// 03_build_ai_request.js와 동일 기준: 헤더 표시명이 실제 사람 이름인지 · 아이디/부서명인지 판별
const DEPT_NAME_RE = /(?:팀|본부|센터|그룹|연구소)(?:[\s(]|$)|[가-힣A-Za-z]{2,}(?:부|실)(?:[\s(]|$)|\b(?:Team|Department|Dept\.?)\b/i;
const isIdLike = (s) => {
  const t = String(s || '').trim();
  return /^[a-z0-9._-]+$/i.test(t) && /[._\d]/.test(t);
};
const isRealPersonDisp = (s) => {
  const t = String(s || '').trim();
  return t.length >= 2 && !/@/.test(t) && !isIdLike(t) && !DEPT_NAME_RE.test(t);
};
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const foldLatin = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const nameWords = (s) => foldLatin(s).split(/[^a-z0-9가-힣一-鿿]+/).filter(Boolean);
function isPartialOfDisp(part, disp) {
  const p = String(part || '').trim();
  const d = String(disp || '').trim();
  if (!p || !d) return false;
  const pSq = squash(foldLatin(p));
  const dSq = squash(foldLatin(d));
  if (!pSq || pSq === dSq || pSq.includes(dSq)) return false;
  const dWords = nameWords(d);
  const pWords = nameWords(p);
  if (dWords.length >= 2 && pWords.length >= 1 && pWords.length <= dWords.length) {
    const allMatch = pWords.every((pw) => dWords.some((dw) => dw === pw || (pw.length === 1 && dw.startsWith(pw))));
    if (allMatch && (pWords.length < dWords.length || pWords.some((pw) => pw.length === 1))) return true;
  }
  if (dWords.length === 1 && dSq.length >= 3 && pSq.length >= 2 && dSq.includes(pSq)) return true;
  return false;
}
const KO_NAME_SUFFIX = '(?:입니다|드림|올림|배상|씀|님|씨|팀장|대리|과장|차장|부장|매니저|사원|주임|선임|책임|실장|대표|이사|본부장|담당자|의|은|는|이|가|께서)';
function isNameGrounded(name, text) {
  const n = String(name || '').trim();
  if (n.length < 2 || isIdLike(n)) return false;
  const t = String(text || '');
  if (!t) return false;
  const pat = escapeRe(n).replace(/\s+/g, '\\s+');
  if (/[가-힣]/.test(n)) {
    return new RegExp(`(?<![가-힣])${pat}(?=$|[^가-힣]|${KO_NAME_SUFFIX})`).test(t);
  }
  if (/[A-Za-zÀ-ɏḀ-ỿ]/.test(n)) {
    return new RegExp(`(?<![A-Za-z0-9À-ɏḀ-ỿ])${pat}(?![A-Za-z0-9À-ɏḀ-ỿ])`, 'i').test(t);
  }
  return t.includes(n);
}
const DATE_WORD =/일정|날짜|납기|시점|희망일|기한|date|deadline|timeline|fecha|plazo|日期|交期/i;

// ── 번역 문장 짝 정렬 ──
// AI가 준 [{src, ko}]의 src를 원문 본문에서 순서대로 찾아 위치(start·end)를 붙인다. 공백 차이는 허용(\s+).
// 못 찾은 문장은 start=-1 (화면에서 번역만 보이고 원문 강조는 없음). 이어지는 문장 사이의 원문 간격에
// 줄바꿈이 있으면 번역 body에도 같은 줄바꿈을 넣어 문단 모양을 유지한다.
function alignTranslation(body, segs) {
  const text = String(body || '');
  let cur = 0;
  const out = (Array.isArray(segs) ? segs : []).map((s) => ({ src: String((s && s.src) || '').trim(), ko: String((s && s.ko) || '').trim() }))
    .filter((s) => s.src || s.ko)
    .map((s) => {
      const pat = s.src && s.src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      const re = pat ? new RegExp(pat, 'g') : null;
      let found = null;
      if (re) { re.lastIndex = cur; found = re.exec(text); }
      if (!found) return { ...s, start: -1, end: -1 };
      cur = found.index + found[0].length;
      return { ...s, start: found.index, end: cur };
    });
  // sep: 이 문장 뒤에 올 구분자 (화면의 번역 칸도 같은 값으로 문단을 나눈다)
  out.forEach((s, i) => {
    const next = out[i + 1];
    const gap = next && s.end >= 0 && next.start >= 0 ? text.slice(s.end, next.start) : ' ';
    s.sep = !next ? '' : /\n\s*\n/.test(gap) ? '\n\n' : /\n/.test(gap) ? '\n' : ' ';
  });
  return { segments: out, body: out.map((s) => s.ko + s.sep).join(''), aligned: out.filter((s) => s.start >= 0).length };
}

return $input.all().map((it) => {
  // OpenAI 요청 본문(이미지 base64 포함)과 마스킹 임시 매핑(piiMap)은 결과 저장 대상이 아니므로 제거
  const { openaiRequest, openaiUrl, piiMap, ...m } = it.json;
  const a = m.analysis;
  const scan = m.attachmentScan || { results: [] };

  // AI 분석 자체가 실패한 경우: 노랑 + 수동 확인
  if (!a) {
    const attachments = (m.attachments || []).map(({ base64, headHex, ...rest }) => ({ ...rest, hasImage: !!base64 }));
    return { json: { ...m, attachments, analysis: null,
      summary: ['AI 분석 실패 — 담당자 수동 확인 필요', `오류: ${String(m.analysisMeta.error).slice(0, 200)}`, `첨부: ${scan.summary || '-'}`],
      extracted: null, language: { code: '?', name: '확인 필요', needsTranslation: false },
      judgement: { signal: '노랑', reasons: [`AI 분석 실패: ${m.analysisMeta.error}`], missing: [], attachmentMissing: false, conflicts: [], checks: [],
        dateCheck: { need: false, kind: '없음', original: '', reason: '' },
        priority: { level: '날짜 확인 필요', dday: null, dueDate: null, basis: 'AI 분석 실패로 희망 일정 미확인', dueType: '없음', deferred: false, urgentExpressions: [] } } } };
  }

  // 번역: 문장 짝을 원문 위치에 맞추고, 알림 메일·대시보드가 쓰는 body를 짝에서 조립 (구버전 응답의 body만 있는 경우는 그대로)
  if (a.translation_ko && Array.isArray(a.translation_ko.segments)) {
    const t = alignTranslation(m.body, a.translation_ko.segments);
    a.translation_ko = { ...a.translation_ko, segments: t.segments, body: t.body || a.translation_ko.body || '' };
  }

  const subject = (m.subject || '').trim();
  // 근거 대조용 원문: 제목 + 보낸 사람 + 본문 + 정상 첨부 텍스트
  const srcText = [m.subject, m.from.raw, m.from.email, m.body, ...(m.attachments || []).map((x) => x.text || '')].join('\n');
  const src = squash(srcText);
  const checks = [];

  // 고객사명·발신자명: 괄호 안 원문 병기가 메일에 없는 표기면 지운다 (예: 한국어 메일에 없던 한자 표기)
  const grounded = (v, label) => {
    if (!v || /^\(/.test(v)) return v;
    return v.replace(/\s*\(([^()]+)\)\s*$/, (all, inner) => {
      if (src.includes(squash(inner)) || /미기재|확인 필요/.test(inner)) return all;
      checks.push(`${label} 괄호 표기 "${inner}"는 메일에 없어 삭제`);
      return '';
    }).trim();
  };
  let company = grounded(a.company, '고객사명');
  // "개인 브랜드"처럼 회사를 설명하는 일반 표현은 이름이 아님 → 누락 (고객사명을 다시 묻게 함)
  if (company && /^(개인|1인|신규|자체|저희|우리|작은|소규모)?\s*(브랜드|회사|업체|사업자|스타트업|법인)$|^(my|our|personal|new|own)\s+(brand|company|business)$/i.test(company.trim())) {
    checks.push(`고객사명 "${company}"는 회사 이름이 아닌 일반 표현 → 누락`);
    company = '(누락)';
  }
  let senderName = grounded(a.sender_name, '발신자명');
  const disp = String((m.from && m.from.name) || '').trim();
  const emailLocal = String((m.from && m.from.email) || '').split('@')[0].trim();
  const nonHeaderSrcText = [m.subject, m.body, ...(m.attachments || []).map((x) => x.text || '')].join('\n');
  const senderParen = String(senderName || '').match(/^([^()]*?)\s*\(([^()]+)\)\s*$/);
  const senderOuter = (senderParen ? senderParen[1] : String(senderName || '')).trim();
  const senderInner = (senderParen ? senderParen[2] : '').trim();

  if (isRealPersonDisp(disp)) {
    // 헤더에 실제 발신자 성명이 있는데 [SENDER_1] 마스킹 영향 등으로 누락/담당자명 미기재/부서명만 출력된 경우 복원 (예: F01)
    const missingOrDept = !senderName
      || /^\(누락/.test(senderName)
      || /담당자명\s*미기재/.test(senderName)
      || (DEPT_NAME_RE.test(senderOuter) && !squash(senderName).includes(squash(disp)));
    if (missingOrDept) {
      const prev = senderName || '(빈 값)';
      senderName = disp;
      checks.push(`발신자 헤더 실제 성명 "${disp}"가 있으나 AI가 "${prev}"로 응답해 "${disp}"로 복원`);
    } else if (!squash(senderName).includes(squash(disp))) {
      // AI가 본문의 줄임 이름만 출력해 성 등이 유실된 경우(예: "Emily Carter" → "에밀리 (Emily)" / "Emily") 전체 성명 반영 (예: F05)
      const dispWords = nameWords(disp);
      const outerWords = senderOuter ? senderOuter.split(/\s+/).filter(Boolean) : [];
      const partialInner = !!(senderInner && isPartialOfDisp(senderInner, disp));
      const partialOuter = !!(!senderInner && isPartialOfDisp(senderOuter, disp));
      const idInner = !!(senderInner && (isIdLike(senderInner) || (!/\s/.test(senderInner) && emailLocal && senderInner.toLowerCase() === emailLocal.toLowerCase())));
      const accentOnlyDiff = !!(senderInner && squash(foldLatin(senderInner)) === squash(foldLatin(disp)));
      const koOnlyForForeign = !!(!senderInner && !/[가-힣]/.test(disp) && /^[가-힣\s]+$/.test(senderOuter) && !src.includes(squash(senderOuter)));
      if (partialInner || partialOuter || idInner || accentOnlyDiff || koOnlyForForeign) {
        const prev = senderName;
        if (partialOuter || (koOnlyForForeign && dispWords.length >= 2 && outerWords.length < dispWords.length)
          || ((partialInner || idInner) && (!senderOuter || (dispWords.length >= 2 && outerWords.length < dispWords.length)))) {
          senderName = disp;
        } else {
          senderName = `${senderOuter} (${disp})`;
        }
        checks.push(`발신자명 "${prev}"를 발신자 헤더 실제 성명 "${disp}" 기준으로 "${senderName}"로 보정`);
      }
    }
  } else {
    // 표시 이름이 메일 아이디 형태(예: jh.lee)이거나 괄호 안에 아이디/이메일 접두사가 붙은 경우:
    // 본문·제목·첨부에 실제 이름 근거가 없으면 AI가 아이디에서 지어낸 환각(예: "이 지 (jh.lee)")으로 차단 → 확인 필요 (예: F08)
    const hasIdParen = !!(senderInner && (isIdLike(senderInner) || (!/\s/.test(senderInner) && emailLocal && senderInner.toLowerCase() === emailLocal.toLowerCase())));
    if ((isIdLike(disp) || hasIdParen) && !/^\(확인 필요:/.test(senderName || '')) {
      const idLabel = disp || senderInner || emailLocal;
      const innerRealGrounded = !!(senderInner && !hasIdParen && !/미기재|확인 필요/.test(senderInner) && isNameGrounded(senderInner, nonHeaderSrcText));
      const outerGrounded = isNameGrounded(senderOuter, nonHeaderSrcText);
      const startsWithId = !!(senderName && idLabel && squash(senderName).startsWith(squash(idLabel)));
      if (!senderName || /^\(누락/.test(senderName) || startsWithId || (!outerGrounded && !innerRealGrounded)) {
        const prev = senderName || '(빈 값)';
        senderName = `(확인 필요: ${idLabel})`;
        checks.push(`발신자명 "${prev}"는 메일 아이디("${idLabel}") 기반 추정/미확인으로 차단 → 확인 필요`);
      }
    }
  }
  // 이메일 주소는 사람 이름이 아니다 → 비운 것으로 보고 아래 부서 서명 규칙으로 넘긴다 (예: F09 헤더 이름 없음 → AI가 주소를 그대로 씀)
  if (senderName && /[^\s@]+@[^\s@]+\.[^\s@]+/.test(senderName)) { checks.push(`발신자명 "${senderName}"는 이메일 주소라 이름이 아님 → 비움`); senderName = ''; }
  // 사람 이름은 없지만 부서 명의 서명이 있으면 누락이 아님 → "부서명 (담당자명 미기재)", 고객에게 묻지 않는다
  if (!senderName || /^\(누락/.test(senderName)) {
    const d = (m.body || '').match(DEPT_KO) || (m.body || '').match(DEPT_EN);
    if (d) { senderName = `${d[1].trim()} (담당자명 미기재)`; checks.push(`사람 이름 없이 부서 "${d[1].trim()}" 명의 서명 → 누락으로 보지 않음`); }
  }
  // 메일 언어: 규칙으로 판정 (본문 → 없으면 제목·첨부)
  let langCode = detectLang(m.body) || detectLang(`${m.subject || ''}\n${(m.attachments || []).map((x) => x.text || '').join('\n')}`) || a.language || 'ko';
  // 규칙이 언어 이름까지는 모를 때('en' 기본값·'xx' 미상 문자): AI가 한국어가 아닌 다른 언어로 답했으면 그 코드를 쓴다 (번역 여부는 규칙이 정함)
  const aiLang = String(a.language || '').toLowerCase().slice(0, 2);
  if ((langCode === 'en' || langCode === 'xx') && /^[a-z]{2}$/.test(aiLang) && aiLang !== 'ko' && aiLang !== langCode) langCode = aiLang;
  if (a.language && a.language !== langCode) checks.push(`AI가 언어를 "${a.language}"로 답했으나 원문 기준 "${langCode}"로 판정`);
  // 외국어(한자·가나) 고유명사는 한국어 표기가 앞에 와야 한다 (참고 표시)
  if (langCode !== 'ko') {
    [['고객사명', company], ['발신자명', senderName]].forEach(([k, v]) => { if (v && !/^\(/.test(v) && (/[぀-ヿ一-鿿]/.test(v.replace(/\([^)]*\)/g, '')) || !/^[가-힣]/.test(v.trim()))) checks.push(`${k} "${v}"에 한국어 표기 없음`); });
  }
  // 의뢰서(첨부)의 칸이 비어 있고 본문도 없으면, AI가 다른 칸에서 추측한 값 대신 누락으로 둔다
  const attText = (m.attachments || []).map((x) => x.text || '').join('\n');
  const noBody = !(m.body || '').trim();
  const blank = (label) => new RegExp(`^\\s*${label}\\s*(\\|\\s*)?$`, 'm').test(attText);
  // 제품 분류: 고객이 내용물(품목)이 아직 미정이라고 밝힌 경우 표시 (고객에게 다시 묻지 않기 위해)
  let category = a.product_category;
  // AI가 "스킨케어 / (모호: A / B)"처럼 표시를 뒤에 붙여 답한 경우 → 표시가 앞에 오도록 정리 (누락·모호 판정이 빠지지 않게)
  const mark = String(category || '').indexOf('(모호');
  if (mark > 0) category = category.slice(mark).trim();
  // 고객이 품목 후보 2개 이상을 놓고 정하지 않았으면(AI가 후보를 나열) → 하나로 확정하지 않고 모호
  // 한국어 메일이면 후보가 원문에 실제로 있어야 인정 (AI가 만든 후보 차단). 외국어 메일은 번역된 후보라 대조 생략
  const isKo = !detectLang(m.body) || detectLang(m.body) === 'ko';
  const cands = (a.product_candidates || []).map((s) => String(s).trim()).filter(Boolean)
    .filter((c) => !isKo || src.includes(squash(c)) || (checks.push(`품목 후보 "${c}"는 메일에 없어 제외`), false));
  if (cands.length >= 2 && !/^\(/.test(category || '')) { checks.push(`고객이 품목을 "${cands.join(' / ')}" 중 정하지 않아 제품 분류 "${category}" → 모호`); category = `(모호: ${cands.join(' / ')})`; }
  // "토너패드로 갈지 미스트로 갈지 논의 중"처럼 고객이 품목 후보를 두고 정하지 않은 경우 → (모호: A / B)
  const amb = srcText.match(/([가-힣A-Za-z]+?)(?:으로|로)\s*갈지\s*([가-힣A-Za-z]+?)(?:으로|로)\s*갈지/);
  if (amb && !/^\(/.test(category || '')) { checks.push(`고객이 품목을 "${amb[1]} / ${amb[2]}" 중 정하지 않아 제품 분류 → 모호`); category = `(모호: ${amb[1]} / ${amb[2]})`; }
  let inquiryType = a.inquiry_type;
  // 의뢰서의 '의뢰 구분' 칸이 비어 있으면 제품 분류 칸과 같은 규칙으로 다른 칸에서 추측하지 않고 (누락) → 고객에게 확인 (예: F19)
  // 의뢰서가 아닌 메일은 "용기는 자체 수급"처럼 근거가 있으면 제형 개발
  const selfContainer = SELF_CONTAINER.test(srcText);
  const inquiryBlank = noBody && blank('의뢰\\s*구분');
  if (inquiryBlank && inquiryType && !/^\(/.test(inquiryType)) { checks.push(`의뢰서 '의뢰 구분' 칸이 비어 있어 문의유형 "${inquiryType}" → (누락)`); inquiryType = '(누락)'; }
  if ((!inquiryType || /^\(/.test(inquiryType)) && selfContainer && !inquiryBlank) { checks.push('"용기 자체 수급" 언급 → 문의유형 제형 개발'); inquiryType = '제형 개발'; }
  // 고객이 품목·내용물을 아직 정하지 않았다고 밝혔는지 (용기 소싱 선검토 판정에 사용)
  const productUndecided = (srcText.split(/[\n.。,;]/)).some((l) => PRODUCT_WORD.test(l) && UNDECIDED.test(l) && !/일정|날짜|납기|date|fecha/i.test(l));
  // 소분류만 누락("스킨케어 / (누락: 내용물 미정)")이면 품목을 모르는 것이므로 분류 전체를 누락으로 보고 아래 규칙을 탄다 (예: F07)
  if (/^[^/(]+\/\s*\(누락/.test(category || '')) { checks.push(`제품 분류 "${category}"는 소분류가 누락이라 누락으로 처리`); category = category.replace(/^[^/]+\/\s*/, ''); }
  if (noBody && blank('제품\\s*분류') && category && !/^\(/.test(category)) { checks.push(`의뢰서 '제품 분류' 칸이 비어 있어 제품 분류 "${category}" → (누락)`); category = '(누락)'; }
  if ((!category || /^\(누락(?::\s*.*미정)?\)$/.test(category)) && productUndecided) category = '(누락: 내용물 미정)';
  // AI가 '(누락: 내용물 미정)'이라 답해도 메일에 미정이라고 밝힌 문장이 없으면 그냥 누락 → 초안에서 고객에게 제품 품목을 묻는다 (예: F07)
  if (/^\(누락:\s*내용물 미정\)$/.test(category || '') && !productUndecided) { checks.push('메일에 내용물 미정이라는 문장이 없어 제품 분류 "(누락: 내용물 미정)" → (누락)'); category = '(누락)'; }
  // 제품 분류 대분류 검증 (CA-060): 허용 8종 밖이면 알려진 동의어로 정규화
  if (category && !/^\(/.test(String(category).trim())) {
    const parts = String(category).split('/');
    const major = (parts[0] || '').trim();
    const minor = parts.slice(1).join('/').trim();
    if (major && !ALLOWED_MAJOR_CATEGORIES.has(major)) {
      const mapped = MAJOR_CATEGORY_SYNONYMS[major] || MAJOR_CATEGORY_SYNONYMS[major.replace(/\s+/g, '')];
      if (mapped) {
        const prev = category;
        category = minor ? `${mapped} / ${minor}` : mapped;
        checks.push(`제품 분류 대분류 정규화: "${prev}" → "${category}"`);
      } else {
        checks.push(`제품 분류 대분류 "${major}"는 허용 8종 밖 — 확인 필요`);
      }
    }
  }

  const extracted = {
    '수신일시': m.receivedAt || '(누락)',
    '발신자명': senderName || '(누락)',
    '발신자 이메일': m.from.email || '(누락)',
    '고객사명': company || '(누락)',
    '이메일 제목': subject || '(제목 없음)',
    '문의유형': inquiryType || '(누락)',
    '제품 분류': category || '(누락)',
    '제품명': gloss(a.product_name),
    '요구일자': '',
    '사용감': gloss(a.texture),
    '색상': gloss(a.color),
    '효능 효과': a.efficacy || '',
    '컨셉': a.concept || '',
    '인증(비건/할랄/천연유기농)': a.certification || '',
    '기타 정보': gloss(a.other),
  };
  // 외국어 메일인데 선택 항목이 번역되지 않고 원문 그대로 남았으면 표시 (값은 지우지 않음 — 원문이라도 정보는 유효)
  // ponytail: 단어 2개 이상·한글 0자 휴리스틱. 영문 고유명사만 있는 짧은 값은 통과
  if (langCode !== 'ko') {
    ['사용감', '색상', '효능 효과', '컨셉'].forEach((k) => {
      const v = extracted[k];
      if (v && !/[가-힣]/.test(v) && (v.match(/[^\s,·/()]{2,}/g) || []).length >= 2) checks.push(`${k} "${v}"가 번역되지 않음 — 원문 확인 필요`);
    });
  }

  // 요구일자(고객사 희망 일정) 검증
  const due = { ...(a.due_date || { type: '없음', original: '', normalized: '' }) };
  // 원문 표현이 메일에 없으면(모델이 만든 날짜) 날짜 없음으로 처리
  if (due.type !== '없음' && (!due.original || !src.includes(squash(due.original)))) {
    checks.push(`희망 일정 "${due.original || due.normalized}"는 메일에서 찾을 수 없어 날짜 없음으로 처리`);
    due.type = '없음'; due.original = ''; due.normalized = '';
  }
  // '최대한 빨리'처럼 시점이 없는 표현은 날짜가 아님 (긴급 표현으로만 반영)
  if (due.type !== '없음' && !TIME_ANCHOR.test(due.original)) {
    checks.push(`"${due.original}"는 시점이 없는 표현이라 날짜 없음으로 처리`);
    due.type = '없음'; due.original = ''; due.normalized = '';
  }
  // 일(日)이 없는 날짜는 상대 표현 (예: "12월 말")
  if (due.type === '명시' && !HAS_DAY.test(due.original)) due.type = '상대';
  // 날짜가 들어 있는 문장이 '회신해 달라'는 요청이고 샘플·납기 같은 제품 일정이 아니면 → 회신 기한 (희망 일정 아님)
  let replyBy = '';
  if (due.type !== '없음') {
    const sent = (srcText.match(/[^.\n。!?！？]+/g) || []).find((x) => squash(x).includes(squash(due.original))) || '';
    if (REPLY_REQ.test(sent) && !MILESTONE.test(sent)) {
      replyBy = due.original;
      checks.push(`"${due.original}"는 콜마의 회신 기한이라 희망 일정에서 제외`);
      due.type = '없음'; due.original = ''; due.normalized = '';
    }
  }
  // 고객이 콜마에 가능 일정·회신을 요청 → 콜마가 일정을 정해 안내할 입장이라 날짜를 되묻지 않는다
  const kolmarProposes = !!replyBy || ASK_US_SCHEDULE.test(srcText);
  // 고객이 일정을 추후 알려주겠다고 했는지: 요구일자 원문 또는 일정 관련 문장에서 확인
  const dateSentences = (srcText.match(/[^.\n。!?]+/g) || []).filter((x) => DATE_WORD.test(x)).join(' ');
  const deferred = due.type === '없음' && (DEFERRED.test(due.original) || DEFERRED.test(dateSentences));

  if (due.type === '명시' && due.normalized) extracted['요구일자'] = due.normalized;
  else if (due.type === '상대') extracted['요구일자'] = `"${due.original}" (상대 표현${due.normalized ? `, 추정 ${due.normalized}` : ''})`;
  // 회신 기한은 희망 일정(우선순위 계산)에서는 빼지만, 추출값에는 회신 요청으로 남긴다 (예: F10 "다음 주 중")
  else if (replyBy) extracted['요구일자'] = `"${replyBy}" (회신 요청${HAS_DAY.test(replyBy) ? '' : ', 상대 표현'})`;
  else extracted['요구일자'] = due.original ? `(날짜 없음: "${due.original}")` : '';
  // 고객이 일정을 추후 알려주겠다고 했으면 기타 정보에도 남긴다 (예: F12)
  if (deferred && !/추후/.test(extracted['기타 정보'] || '')) extracted['기타 정보'] = [extracted['기타 정보'], '요구일자 추후 전달 예정'].filter(Boolean).join(', ');

  // 필수값 검사
  // 용기 소싱 요청이면서 고객이 내용물 미정을 명시한 경우(구체 후보 모호가 아닌 '(누락: 내용물 미정)'):
  // 용기 사양 선검토 대상이므로 '제품 분류'를 필수 누락으로 보지 않는다 (다른 누락·불일치·첨부 차단이 없으면 초록)
  const containerPreReview = extracted['문의유형'] === '용기 소싱'
    && /^\(누락:\s*내용물 미정\)$/.test(extracted['제품 분류'] || '')
    && productUndecided;
  const REQUIRED = ['수신일시', '발신자명', '발신자 이메일', '고객사명', '이메일 제목', '문의유형', '제품 분류'];
  const missing = REQUIRED.filter((k) => isMissing(extracted[k]) && !(containerPreReview && k === '제품 분류'));

  const reasons = [];
  let signal = '초록';
  const blocking = scan.results.filter((r) => r.status !== '정상');
  if (blocking.length) {
    signal = '빨강';
    blocking.forEach((r) => reasons.push(`첨부 ${r.status}: ${r.name} — ${r.issue}`));
    // 빨강이어도 본문에서 읽은 값은 유지. 판단 근거가 첨부에만 있던 항목은 '(분석 불가)'로 표시
    missing.forEach((k) => { if (k === '제품 분류' || k === '문의유형') extracted[k] = '(분석 불가)'; });
  }
  const conflicts = Array.isArray(a.conflicts) ? a.conflicts.map((x) => String(x || '').trim()).filter(Boolean) : [];
  const attachMissing = scan.mentionedButMissing || scan.declaredButMissing;
  if (signal !== '빨강') {
    if (missing.length) { signal = '노랑'; reasons.push(`필수값 누락: ${missing.join(', ')}`); }
    if (attachMissing) { signal = '노랑'; reasons.push('첨부파일 누락: 본문에서 첨부를 언급했으나 실제 첨부 없음'); }
    if (conflicts.length) { signal = '노랑'; reasons.push(`본문·첨부 불일치: ${conflicts.join('; ')}`); }
  } else if (missing.length) reasons.push(`(참고) 필수값 확인 불가: ${missing.join(', ')}`);
  if (signal === '초록') reasons.push('필수값 모두 확인, 첨부 이상 없음');
  if (containerPreReview) reasons.push('내용물 미정 명시 — 용기 선검토 대상');

  // 우선순위: 오늘(KST)부터 고객사 희망일까지 남은 일수. 화면은 열 때마다 같은 기준으로 다시 계산한다.
  const urgent = a.urgent_expressions || [];
  const today = kstToday();
  // 상대 표현("12월 말")은 추정일로 D-day를 매기지 않는다 — 고객에게 확인한 날짜가 들어오면 그때 표기 (추정일은 estimate로만 보관)
  const d = due.type === '명시' ? dday(today, due.normalized) : null;
  const urgentTxt = urgent.length ? ` + 긴급 표현 "${urgent.join('", "')}"` : '';
  const urgentTag = urgent.length ? ' (긴급 표현 있음)' : '';
  let level; let basis;
  if (d === null) {
    if (deferred) { level = '날짜 추후 전달'; basis = `고객이 일정 추후 전달 예정${due.original ? ` ("${due.original}")` : ''}`; }
    else if (due.type === '상대') { level = `날짜 확인 필요${urgentTag}`; basis = `희망 일정 "${due.original}" (상대 표현) — 고객 확인 후 D-day 표기`; }
    else if (kolmarProposes) { level = `일정 안내 필요${urgentTag}`; basis = `고객이 콜마 측 가능 일정·회신을 요청${replyBy ? ` (회신 기한 "${replyBy}")` : ''} — 콜마가 일정을 정해 안내`; }
    else { level = `날짜 확인 필요${urgentTag}`; basis = due.original ? `날짜 특정 불가 ("${due.original}")` : '메일에 희망 일정 없음'; }
    basis += urgentTxt;
  } else {
    level = d <= 14 || urgent.length ? '긴급' : d <= 45 ? '보통' : '여유';
    const dl = d > 0 ? `D-${d}` : d === 0 ? 'D-Day' : `D+${-d} 지남`;
    basis = `희망일 ${due.normalized}${due.type === '상대' ? ` ("${due.original}" 추정)` : ''} · 오늘(${today}) 기준 ${dl}${urgentTxt}`;
  }
  // 고객에게 정확한 날짜를 물어야 하는지: 상대 표현이거나 날짜가 없는 경우 (고객이 추후 전달한다고 했으면 묻지 않음)
  const dateCheck = due.type === '상대'
    ? { need: true, kind: '상대', original: due.original, reason: `희망 일정이 상대 표현("${due.original}")이라 정확한 날짜 확인 필요` }
    : due.type === '없음' && !deferred && !kolmarProposes
      ? { need: true, kind: '없음', original: due.original, reason: '메일에 희망 일정이 없어 날짜 확인 필요' }
      : { need: false, kind: due.type, original: due.original,
        reason: deferred ? '고객이 일정 추후 전달 예정 — 묻지 않음' : due.type === '없음' && kolmarProposes ? '고객이 콜마 측 가능 일정·회신을 요청 — 날짜를 묻지 않음' : '' };
  if (!dateCheck.need && dateCheck.reason && due.type === '없음' && kolmarProposes) reasons.push(dateCheck.reason);
  if (dateCheck.need) reasons.push(dateCheck.reason);

  // 3줄 요약 정리 (빈 줄 방지)
  const summary = (a.summary || []).slice(0, 3).map(tidySummary).filter(Boolean);
  while (summary.length < 3) summary.push('-');
  // 원문에 없는 숫자가 든 구절은 지운다 — 요약 2·3줄과 선택 추출값 (1줄은 유형·고객사·품목이라 그대로)
  // 근거는 원문만 (정규화한 희망일 "2027-01-15"를 넣으면 "01"이 "1개"의 근거가 되어 버림 — 월 이름은 월 자리에서만 인정)
  const nums = groundNumbers(srcText);
  const removed = [];
  for (let i = 1; i < 3; i++) summary[i] = dropUngrounded(summary[i], nums, removed) || '-';
  ['제품명', '사용감', '색상', '효능 효과', '컨셉', '기타 정보'].forEach((k) => { extracted[k] = dropUngrounded(extracted[k], nums, removed); });
  if (removed.length) checks.push(`원문에 없는 숫자가 든 구절 삭제: ${removed.map((x) => `"${x}"`).join(', ')}`);
  // SPF·PA 같은 수치 사양이 원문에 있는데 요약에 없으면 2줄 앞에 넣는다
  const specs = [...new Set((srcText.match(SPEC_RE) || []).map((x) => x.replace(/\s+/g, '').toUpperCase()))];
  const missSpecs = specs.filter((x) => !squash(summary.join(' ')).toUpperCase().includes(x));
  if (missSpecs.length) { summary[1] = summary[1] === '-' ? missSpecs.join(' ') : `${missSpecs.join(' ')}, ${summary[1]}`; checks.push(`요약에 빠진 수치 사양 추가: ${missSpecs.join(' ')}`); }
  // 요약 1줄 고객사 자리 보정 (CA-027): 고객사명이 누락인데 3구간 가운데에 엉뚱한 단어가 들어가면 '고객사 미기재'로 교정
  if (isMissing(extracted['고객사명'])) {
    const line1Parts = String(summary[0] || '').split(/\s*·\s*/);
    if (line1Parts.length === 3 && !/(고객사\s*)?미기재|\(누락\)/.test(line1Parts[1])) {
      const prev = summary[0];
      line1Parts[1] = '고객사 미기재';
      summary[0] = line1Parts.join(' · ');
      checks.push(`요약 1줄 고객사 자리 보정: "${prev}" → "${summary[0]}"`);
    }
  }
  // 요약 일정 누락 보강 (CA-025): 명시·상대 요구일자가 있는데 3줄 요약에 날짜·기한 표현이 없으면 3줄에 근거 있는 일정 구절 추가
  if (due.type === '명시' || due.type === '상대') {
    const duePhrase = due.type === '명시' && due.normalized ? `희망일 ${due.normalized}` : (due.original ? `희망 일정 ${due.original}` : '');
    const sumAll = summary.join(' ');
    const sumSq = squash(sumAll);
    const hasDue = (due.normalized && sumSq.includes(squash(due.normalized)))
      || (due.original && sumSq.includes(squash(due.original)))
      || SUMMARY_DATE_RE.test(sumAll);
    if (!hasDue && duePhrase) {
      if (summary[2] === '-') {
        summary[2] = duePhrase;
      } else if (`${summary[2]}, ${duePhrase}`.length <= 90) {
        summary[2] = `${summary[2]}, ${duePhrase}`;
      } else {
        const budget = Math.max(20, 85 - duePhrase.length - 2);
        const trimmed = summary[2].slice(0, budget).replace(/[,·\s]+[^,·]*$/, '').trim() || summary[2].slice(0, budget).trim();
        summary[2] = `${trimmed}, ${duePhrase}`;
      }
      checks.push(`요약에 빠진 희망 일정 추가: ${duePhrase}`);
    }
  }

  // 초안 제목에 쓸 문의 요지 (AI 추천). 없으면 제품명·품목·문의유형으로 만든다
  const kind = /용기/.test(extracted['문의유형']) && !/제형/.test(extracted['문의유형']) ? '용기 소싱' : '개발';
  const item = (extracted['제품명'] || '').replace(/\s*\(.*?\)\s*/g, ' ').trim()
    || (/^\(/.test(extracted['제품 분류'] || '') ? '' : ((extracted['제품 분류'] || '').split('/')[1] || '').trim());
  const subjectTopic = gloss(a.subject_topic || '').replace(/\s*(문의|요청)$/, '').trim() || (item ? `${item} ${kind}` : '');

  const judgement = {
    signal,
    reasons,
    missing,
    attachmentMissing: !!attachMissing,
    conflicts,
    // dday = 판정한 날(오늘 KST) 기준. 화면·알림은 dueDate로 오늘 기준 D-day와 등급을 다시 계산한다.
    // estimate = 상대 표현의 추정일 (D-day에는 쓰지 않음 — 고객이 날짜를 회신하면 새 메일로 다시 분석)
    priority: { level, dday: d, dueDate: d === null ? null : due.normalized, estimate: due.type === '상대' ? (due.normalized || null) : null,
      basis, dueType: due.type, deferred, kolmarProposes: due.type === '없음' && kolmarProposes, replyBy, urgentExpressions: urgent, judgedOn: today },
    dateCheck,
    checks, // LLM 값 자동 보정·검증 기록 (참고)
    productUndecided, // 고객이 품목·내용물 미정이라고 밝힘
    containerPreReview, // 용기 소싱 + 내용물 미정 명시 → 용기 선검토 대상 (초록 허용)
  };
  const language = { code: langCode, name: LANG[langCode] || `외국어 (${langCode})`, needsTranslation: langCode !== 'ko' };

  // 무거운 원본 데이터(이미지 base64) 제거 — 결과 저장용
  const attachments = (m.attachments || []).map(({ base64, headHex, ...rest }) => ({ ...rest, hasImage: !!base64 }));
  return { json: { ...m, attachments, summary, extracted, judgement, language, subjectTopic } };
});

// 트랙 A 종합 검증 스크립트 (외부 API 호출·실제 메일 발송 없음)
// 사용: node app/scripts/test-a-track.js
// 검증 범위:
//  1. K-16 / K-25: dataset_answer_key.xlsx 파싱·정정 값·예상 우선순위 열·[안내] 수식 확인
//  2. K-34: 외부 LLM 전송 전 PII·등록 고객사 마스킹(노출 0건) + 04_parse_ai 복원 + piiMap 제거 + 11_customer 판정 + fake-openai 배선
//  3. K-20 / K-21 / K-18: F13 점 날짜 유지, F01 일정 보강, F08 고객사 미기재 보정, F11 대분류 정규화
//  4. K-28 / K-29: F16 모호 품목+일정 초안, F09 인사말 중복 제거, 본문↔첨부 불일치 노랑+확인 초안
//  5. K-30: pdf-parse 미설치 vs 깨진 PDF vs DRM/암호 ZIP vs F10 첨부 누락 4종 구분
//  6. K-25: mail.html 긴급순 정렬(동순위 오래된 순 + F08/F11 여유 건 상위 배치) + 시간순은 받은 시각 최신 순만
//  7. 후속 보완 4건: mail.html delivered 표시 / 실제 Gmail 계정 잔여 0건 / mailbox.fromImap X-Kolmar-Id 충돌 방지 / 04_parse_ai 오류 첫 줄만 사용
//  8. 실측 버그 2건: [SENDER_1] 마스킹 부작용(F01·F05) 보정 + 아이디 환각 차단 우회(F08 "이 지 (jh.lee)") 방지 + F03·F06·F09·F15 역회귀 방지
//  9. 기존 고객 프로젝트 코드(projectCode) 연동: 3열 테이블 무중단 호환 + 11_customer 추출 우선순위 + mail.html / 08_notify / report.js 표시 일관성

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const zip = require('../server/zip');
const { loadInbox, readAttachment, fromImap, attachmentPath } = require('../server/mailbox');

const APP_DIR = path.join(__dirname, '..');
const CODE_DIR = path.join(APP_DIR, 'n8n', 'code');
const ANSWER_KEY_PATH = path.join(APP_DIR, 'dataset', 'dataset_answer_key.xlsx');
const MAIL_HTML_PATH = path.join(APP_DIR, 'public', 'mail.html');
const FIXTURE_PATH = path.join(APP_DIR, 'fixtures', 'results.sample.json');
// 예전에 쓰던 실제 Gmail 계정 아이디 (저장소에 주소가 그대로 남지 않도록 나눠 적는다)
const OLD_GMAIL_ID = new RegExp(['kolmar', 'test', '578'].join(''), 'i');

function runNode(file, items, ctx = {}) {
  const src = fs.readFileSync(path.join(CODE_DIR, file), 'utf8');
  const $input = { all: () => items };
  const $ = (name) => ({ all: () => ctx[name] || [], itemMatching: (i) => (ctx[name] || [])[i] });
  const fn = new Function('$input', '$', '$execution', `return (function(){${src}\n})();`);
  return fn($input, $, { id: 'test-a-track' });
}

// ── 순수 Node xlsx 파서 (zip.js 기반 — exceljs 미설치 환경에서도 시트·값·수식 검증) ──
function decodeXml(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function colIndex(ref) {
  let n = 0;
  for (const c of ref.replace(/\d+/g, '')) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}
function parseXlsx(filePath) {
  const buf = fs.readFileSync(filePath);
  const entries = zip.listEntries(buf);
  const get = (name) => {
    const e = entries.find((x) => x.name === name);
    return e ? zip.readEntry(buf, e).toString('utf8') : null;
  };
  const ssXml = get('xl/sharedStrings.xml') || '';
  const shared = (ssXml.match(/<si>[\s\S]*?<\/si>/g) || []).map((si) =>
    decodeXml((si.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
  const wbXml = get('xl/workbook.xml') || '';
  const relsXml = get('xl/_rels/workbook.xml.rels') || '';
  const relMap = {};
  for (const tag of relsXml.match(/<Relationship\b[^>]*>/g) || []) {
    const idM = tag.match(/\bId="([^"]+)"/);
    const tgtM = tag.match(/\bTarget="([^"]+)"/);
    if (!idM || !tgtM) continue;
    const tgt = tgtM[1].replace(/^\/+/, '');
    relMap[idM[1]] = tgt.startsWith('xl/') ? tgt : `xl/${tgt}`;
  }
  const sheets = {};
  const sheetNames = [];
  for (const m of wbXml.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const name = decodeXml(m[1]);
    sheetNames.push(name);
    const xml = get(relMap[m[2]]) || '';
    const rows = {};
    for (const rm of xml.matchAll(/<row [^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
      const rNum = +rm[1];
      const cells = [];
      const formulas = [];
      for (const cm of rm[2].matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ci = colIndex(cm[1]);
        const attrs = cm[2] || '';
        const inner = cm[3] || '';
        const fm = inner.match(/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/);
        if (fm) formulas[ci] = decodeXml(fm[1]);
        let v = '';
        if (/t="s"/.test(attrs)) { const vm = inner.match(/<v>(\d+)<\/v>/); v = vm ? shared[+vm[1]] : ''; }
        else if (/t="inlineStr"/.test(attrs)) v = decodeXml((inner.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join(''));
        else { const vm = inner.match(/<v>([\s\S]*?)<\/v>/); v = vm ? decodeXml(vm[1]) : ''; }
        cells[ci] = v;
      }
      rows[rNum] = { cells, formulas };
    }
    sheets[name] = rows;
  }
  return { sheetNames, sheets };
}

function postJson(url, headers, payload) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = JSON.stringify(payload);
    const req = http.request({
      hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers },
    }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(body) }));
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error(`FAIL  ${name}\n      ${err && err.stack ? err.stack : err}`);
  }
}

(async () => {
  const mails = await loadInbox({ noise: false });
  const byId = Object.fromEntries(mails.map((m) => [m.id, m]));
  const wf = require('../n8n/workflow.json');
  const seedNode = wf.nodes.find((n) => n.name === '기존 고객 목록 (시드)');
  const seedCustomers = seedNode ? new Function(seedNode.parameters.jsCode)().map((x) => x.json) : [];
  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
  const fixtureById = Object.fromEntries((fixture.results || []).map((r) => [r.id, r]));

  // ── 1. K-16 / K-25: 정답표 감사·정정·예상 우선순위·안내 수식 ──
  await test('K-16/K-25 정답표 5시트·정정 6건·예상 우선순위 열·[안내] 수식 검증', () => {
    const { sheetNames, sheets } = parseXlsx(ANSWER_KEY_PATH);
    assert.deepStrictEqual(sheetNames, ['안내', '정답', '선정비교', '메일본문', '담당자']);

    // [안내] 시트 COUNTIF 수식 15개 무결성 확인
    const info = sheets['안내'];
    const expectedFormulas = {
      22: `COUNTIF('정답'!$D$2:$D$21,"비정형")`,
      25: `COUNTIF('정답'!$H$2:$H$21,"초록")`,
      26: `COUNTIF('정답'!$H$2:$H$21,"노랑")`,
      27: `COUNTIF('정답'!$H$2:$H$21,"빨강")`,
      28: `COUNTIF('정답'!$J$2:$J$21,"제형 개발")`,
      33: `COUNTIF('정답'!$L$2:$L$21,"?*")`,
      36: `COUNTIF('정답'!$B$2:$B$21,"팀원*")`,
    };
    for (const [r, f] of Object.entries(expectedFormulas)) {
      assert.strictEqual(info[r].formulas[1], f, `[안내] R${r} 수식 손상`);
    }

    // [정답] 헤더 31열 (기존 1~30열 위치 불변 + 맨 오른쪽 31열 '예상 우선순위')
    const ans = sheets['정답'];
    const headers = ans[1].cells.map((h) => String(h || '').trim());
    assert.strictEqual(headers.length, 31, `열 수 불일치: ${headers.length}`);
    assert.strictEqual(headers[0], 'ID');
    assert.strictEqual(headers[7], '예상 신호등');
    assert.strictEqual(headers[18], '고객사명*');
    assert.strictEqual(headers[29], '기타 정보');
    assert.strictEqual(headers[30], '예상 우선순위');

    const rowMap = {};
    for (let r = 2; r <= 21; r++) {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = (ans[r].cells[i] || '').trim(); });
      rowMap[obj.ID] = obj;
    }
    assert.strictEqual(Object.keys(rowMap).length, 20);

    // 원문 오류 2건 정정 확인
    assert.strictEqual(rowMap.F03['고객사명*'], '상하이메이옌화장품유한회사 (上海美妍化妆品有限公司)');
    assert.ok(rowMap.F03['수정 사항'].includes('上海美妍化妆品有限公司'));
    assert.strictEqual(rowMap.F18['컨셉'], 'banana 라인');
    assert.ok(rowMap.F18['수정 사항'].includes('sample1'));

    // 확정 규칙(12/10) 반영 4건 확인
    assert.strictEqual(rowMap.F05['예상 신호등'], '초록');
    assert.strictEqual(rowMap.F05['전달 대상'], '제형 개발 담당자 (이수민)');
    assert.ok(rowMap.F05['수정 사항'].length > 0);

    assert.strictEqual(rowMap.F12['예상 신호등'], '초록');
    assert.strictEqual(rowMap.F12['전달 대상'], '제형 개발 담당자 (이수민)');
    assert.ok(rowMap.F12['수정 사항'].includes('초록'));

    assert.strictEqual(rowMap.F09['예상 신호등'], '초록');
    assert.strictEqual(rowMap.F09['발신자명*'], '베이프리 디자인기획팀 (담당자명 미기재)');
    assert.strictEqual(rowMap.F09['전달 대상'], '용기 소싱 담당자 (한서진)'); // F02·F04 기준 정합
    assert.ok(rowMap.F09['수정 사항'].includes('초록'));

    assert.strictEqual(rowMap.F15['예상 신호등'], '초록');
    assert.strictEqual(rowMap.F15['발신자명*'], '봄빛코스메틱 상품개발팀 (담당자명 미기재)');
    assert.strictEqual(rowMap.F15['전달 대상'], '제형 개발 담당자 (이수민)');
    assert.ok(rowMap.F15['수정 사항'].includes('초록'));

    // F18: 용기 소싱 + 내용물 미정 명시 → 초록(용기 선검토 대상) 정합 확인
    assert.strictEqual(rowMap.F18['예상 신호등'], '초록');
    assert.strictEqual(rowMap.F18['전달 대상'], '용기 소싱 담당자 (한서진)');
    assert.ok(rowMap.F18['판정 사유'].includes('용기 선검토 대상'));
    assert.ok(rowMap.F18['수정 사항'].includes('초록'));

    // 신호등 분포: 초록 11, 노랑 6, 빨강 3
    const counts = { 초록: 0, 노랑: 0, 빨강: 0 };
    for (const r of Object.values(rowMap)) counts[r['예상 신호등']]++;
    assert.deepStrictEqual(counts, { 초록: 11, 노랑: 6, 빨강: 3 });

    // 예상 우선순위 전 20건 비어 있지 않음 확인
    for (const [id, r] of Object.entries(rowMap)) {
      assert.ok(r['예상 우선순위'].length > 0, `${id} 예상 우선순위 비어 있음`);
    }
    assert.strictEqual(rowMap.F08['예상 우선순위'], '일정 안내 필요 (긴급 표현 있음)');
    assert.strictEqual(rowMap.F11['예상 우선순위'], '일정 안내 필요 (긴급 표현 있음)');
    assert.strictEqual(rowMap.F12['예상 우선순위'], '날짜 추후 전달');
    assert.strictEqual(rowMap.F13['예상 우선순위'], '긴급');
  });

  // ── 2. K-34: PII·등록 고객사 마스킹 + 복원 + piiMap 제거 + 11_customer 판정 ──
  await test('K-34 PII/등록 고객사 마스킹(노출 0건) + 04_parse_ai 복원 + 11_customer 판정', () => {
    // 20건 전체에 대해 01→02→03 실행 후 openaiRequest 문자열 노출 0건 검증
    let items = mails.map((m) => ({ json: { ...m, llm: { enabled: true } } }));
    items = runNode('01_cleanse.js', items).filter((x) => x.json.cleanse.status === '통과');
    items = runNode('02_attachment_scan.js', items);
    // AI 요청 구성: 입력 = 고객 테이블 행(여기서는 입력 없음 = 조회 실패 → 고정 2곳), 메일 = '첨부 스캔' 결과
    const built = runNode('03_build_ai_request.js', [], { '첨부 스캔': items });

    const reqById = Object.fromEntries(built.map((x) => [x.json.id, x.json]));

    // SYSTEM 프롬프트에 보호 토큰 규칙 & conflicts 규칙 포함 확인
    const sysPrompt = built[0].json.openaiRequest.messages[0].content;
    assert.ok(sysPrompt.includes('[EMAIL_1]') && sysPrompt.includes('[CUSTOMER_1]'), 'SYSTEM 보호 토큰 규칙 누락');
    assert.ok(sysPrompt.includes('conflicts'), 'SYSTEM conflicts 규칙 누락');
    assert.ok(built[0].json.openaiRequest.response_format.json_schema.schema.required.includes('conflicts'), 'SCHEMA required conflicts 누락');

    for (const { json: m } of built) {
      const reqStr = JSON.stringify(m.openaiRequest);
      // 1) 이메일 주소 노출 0건
      assert.strictEqual(reqStr.includes(m.from.email), false, `${m.id} 이메일 노출됨: ${m.from.email}`);
      // 2) 시드 기존 고객사명 노출 0건
      assert.strictEqual(reqStr.includes('가나다인터내셔널'), false, `${m.id} 기존 고객사명 노출`);
      assert.strictEqual(reqStr.includes('데일리포레'), false, `${m.id} 기존 고객사명 노출`);
      // 3) 원본 메일 필드 불변 확인
      assert.strictEqual(m.from.email, byId[m.id].from.email);
      assert.strictEqual(m.body, byId[m.id].body);
    }

    // F01: 이메일 + 전화번호(010-0000-1234) + 발신자명(윤지아) 마스킹, 신규 브랜드(올리브앤코)는 유지
    const f01Req = JSON.stringify(reqById.F01.openaiRequest);
    assert.strictEqual(f01Req.includes('010-0000-1234'), false, 'F01 전화번호 노출');
    assert.strictEqual(f01Req.includes('윤지아'), false, 'F01 발신자명 노출');
    assert.ok(f01Req.includes('[EMAIL_1]') && f01Req.includes('[PHONE_1]') && f01Req.includes('[SENDER_1]'));
    assert.ok(f01Req.includes('올리브앤코'), '신규 브랜드명 올리브앤코는 사전 마스킹하지 않아야 함');

    // F19: 첨부 엑셀 내 전화번호(010-0000-4410) + 이메일 + 발신자명(박준호) 마스킹
    const f19Req = JSON.stringify(reqById.F19.openaiRequest);
    assert.strictEqual(f19Req.includes('010-0000-4410'), false, 'F19 첨부 전화번호 노출');
    assert.strictEqual(f19Req.includes('박준호'), false, 'F19 발신자명 노출');

    // F08: 메일 아이디 형태(jh.lee)는 [SENDER_1] 마스킹 제외
    const f08Map = reqById.F08.piiMap;
    assert.strictEqual(f08Map.some((x) => x.token.startsWith('[SENDER_')), false, 'F08 아이디 형태 jh.lee는 SENDER 마스킹 제외');

    // 부서명 표시명 + 국제전화/유선번호 + 커스텀 knownCustomers 단위 검증
    const syntheticDept = runNode('03_build_ai_request.js', [{ json: { company: '커스텀고객사' } }], { '첨부 스캔': [{
      json: {
        id: 'SYN_PII',
        receivedAt: '2026-12-10 10:00',
        originalTz: 'UTC+09:00',
        subject: '문의',
        from: { name: '디자인기획팀', email: 'team@brand.example', raw: '디자인기획팀 <team@brand.example>' },
        declaredAttachments: [],
        body: '유선 02-1234-5678, 국제 +82 10-9876-5432, 고객사 커스텀고객사 문의',
        attachments: [],
        attachmentScan: { results: [] },
      },
    }] })[0].json;
    const synStr = JSON.stringify(syntheticDept.openaiRequest);
    assert.strictEqual(synStr.includes('02-1234-5678'), false, '유선번호 노출');
    assert.strictEqual(synStr.includes('+82 10-9876-5432'), false, '국제번호 노출');
    assert.strictEqual(synStr.includes('커스텀고객사'), false, '고객 테이블 등록 고객사 노출');
    assert.ok(synStr.includes('디자인기획팀'), '부서명 표시명은 SENDER 마스킹 제외');
    assert.strictEqual(syntheticDept.piiMap.some((x) => x.token.startsWith('[SENDER_')), false);

    // 고객 테이블 연동: 조회 성공이면 테이블의 고객사명만, 조회 실패(오류 행·입력 없음)면 고정 2곳
    const f04Only = [{ json: reqById.F04 }].map(({ json: { openaiRequest, openaiUrl, piiMap, ...m } }) => ({ json: m }));
    const maskedWith = (rows) => JSON.stringify(runNode('03_build_ai_request.js', rows, { '첨부 스캔': f04Only })[0].json.openaiRequest);
    assert.strictEqual(maskedWith([{ json: { error: 'table not found' } }]).includes('가나다인터내셔널'), false, '조회 실패 시 고정 2곳으로 대체');
    assert.strictEqual(maskedWith([{ json: { company: '데일리포레' } }]).includes('가나다인터내셔널'), true, '조회 성공이면 테이블에 있는 이름만 가린다');
    assert.strictEqual(maskedWith([{ json: {} }]).includes('가나다인터내셔널'), true, '빈 테이블(행 없음)은 조회 성공');

    // 테이블에 새로 추가한 고객사: LLM 요청에서 가려지고 → 04 복원 → 11 기존 고객
    const newCoRows = [...seedCustomers, { company: '커스텀고객사', domain: 'custom-co.example', note: '시험용 추가 고객' }].map((json) => ({ json }));
    const newCoMail = { id: 'SYN_CO', receivedAt: '2026-12-10 10:00', originalTz: 'UTC+09:00', subject: '크림 개발 문의', dateRaw: '2026-12-10 (목) 10:00',
      from: { name: '', email: 'buyer@gmail.example', raw: 'buyer@gmail.example' }, declaredAttachments: [], attachments: [], attachmentScan: { results: [] },
      body: '안녕하세요, 커스텀고객사입니다. 수분 크림 개발을 의뢰드립니다.' };
    const coReq = runNode('03_build_ai_request.js', newCoRows, { '첨부 스캔': [{ json: newCoMail }] });
    assert.strictEqual(JSON.stringify(coReq[0].json.openaiRequest).includes('커스텀고객사'), false, '테이블에 추가한 고객사명 노출');
    const coTok = coReq[0].json.piiMap.find((x) => x.value === '커스텀고객사').token;
    const coResp = { json: { choices: [{ message: { content: JSON.stringify({ language: 'ko', inquiry_type: '제형 개발', sender_name: '(누락)', company: coTok,
      product_category: '스킨케어 / 크림', product_name: '', texture: '', color: '', efficacy: '', concept: '', certification: '', other: '',
      due_date: { type: '없음', original: '', normalized: '' }, urgent_expressions: [], attachment_mentioned: false, attachment_findings: '', conflicts: [],
      product_candidates: [], summary: [`제형 개발 · ${coTok} · 크림`, '수분 크림', '-'], translation_ko: { subject: '', segments: [] } }), refusal: null } }] } };
    const coParsed = runNode('04_parse_ai.js', [coResp], { 'AI 요청 구성': coReq });
    assert.strictEqual(coParsed[0].json.analysis.company, '커스텀고객사');
    const coCust = runNode('11_customer.js', [], { '초안 생성': runNode('07_drafts.js', runNode('06_judge.js', coParsed)), '고객 목록 조회': newCoRows, '문의 이력 조회': [] });
    assert.strictEqual(coCust[0].json.customer.status, '기존 고객', `테이블에 추가한 고객사 판정: ${JSON.stringify(coCust[0].json.customer)}`);

    // 04_parse_ai 복원 + piiMap 제거 + 06→07→11_customer 판정 검증 (F04 기존 고객, F01 신규, F06 확인 필요)
    const testIds = ['F04', 'F01', 'F06', 'F11'];
    const subBuilt = testIds.map((id) => ({ json: reqById[id] }));
    const mockOpenAiResp = testIds.map((id) => {
      const m = reqById[id];
      const tokOf = (val) => (m.piiMap.find((x) => x.value === val) || {}).token || val;
      const content = id === 'F04' ? {
        language: 'ko', inquiry_type: '용기 소싱',
        sender_name: tokOf('이하은'), company: tokOf('가나다인터내셔널'),
        product_category: '립 메이크업 / 립밤', product_name: '컬러립밤',
        texture: '', color: '투명 오버캡', efficacy: '', concept: '', certification: '',
        other: `담당 ${tokOf('이하은')} (${tokOf('haeun.lee@ganada-intl.example')}), 3.5g, 5,000개`,
        due_date: { type: '상대', original: '12월 중순', normalized: '2026-12-15' },
        urgent_expressions: [], attachment_mentioned: true, attachment_findings: '', conflicts: [],
        product_candidates: [],
        summary: [`용기 소싱 · ${tokOf('가나다인터내셔널')} · 컬러립밤`, '3.5g 사선형 스틱 용기', '샘플 12월 중순 희망, 초도 5,000개'],
        translation_ko: { subject: '', segments: [] },
      } : id === 'F01' ? {
        language: 'ko', inquiry_type: '제형 개발',
        sender_name: tokOf('윤지아'), company: '올리브앤코',
        product_category: '선케어 / 선크림', product_name: '톤업 선크림',
        texture: '촉촉하되 보송', color: '라벤더 톤', efficacy: '자외선 차단, 미백', concept: '데일리 선케어', certification: '비건 (희망)',
        other: `연락처 ${tokOf('010-0000-1234')}, SPF50+ PA++++, 50mL`,
        due_date: { type: '명시', original: '12월 18일', normalized: '2026-12-18' },
        urgent_expressions: [], attachment_mentioned: false, attachment_findings: '', conflicts: [],
        product_candidates: [],
        summary: ['제형 개발 · 올리브앤코 · 톤업 선크림', 'SPF50+ PA++++, 라벤더 톤', '50mL, 1차 샘플 12월 18일 희망'],
        translation_ko: { subject: '', segments: [] },
      } : id === 'F06' ? {
        language: 'es', inquiry_type: '제형 개발',
        sender_name: tokOf('Lucía Fernández'), company: '(누락)',
        product_category: '립 메이크업 / 립오일', product_name: '틴트 립오일',
        texture: '촉촉', color: '코랄 핑크', efficacy: '보습', concept: '광택 오일', certification: '',
        other: '용기 자체 수급',
        due_date: { type: '명시', original: '29 de enero de 2027', normalized: '2027-01-29' },
        urgent_expressions: [], attachment_mentioned: false, attachment_findings: '', conflicts: [],
        product_candidates: [],
        summary: ['제형 개발 · 고객사 미기재 · 립오일', '코랄 핑크·로즈', '1차 샘플 2027-01-29 희망'],
        translation_ko: { subject: '립오일 개발 문의', segments: [{ src: tokOf('Lucía Fernández'), ko: tokOf('Lucía Fernández') }] },
      } : {
        language: 'ko', inquiry_type: '용기 소싱',
        sender_name: tokOf('오지현'), company: tokOf('데일리포레'),
        product_category: '기초 / 밤', product_name: '멀티밤',
        texture: '', color: '', efficacy: '', concept: '리뉴얼', certification: '', other: '',
        due_date: { type: '상대', original: '이번 주 안', normalized: '2026-11-20' },
        urgent_expressions: ['급해서', '이번 주 안으로'], attachment_mentioned: true, attachment_findings: `${tokOf('데일리포레')}_리뉴얼_사양표.xlsx`,
        conflicts: [], product_candidates: [],
        summary: [`용기 소싱 · ${tokOf('데일리포레')} · 멀티밤`, '용기만 변경', '이번 주 안 회신 요청'],
        translation_ko: { subject: '', segments: [] },
      };
      return { json: { choices: [{ message: { content: JSON.stringify(content), refusal: null } }], usage: { total_tokens: 100 } } };
    });

    const parsed = runNode('04_parse_ai.js', mockOpenAiResp, { 'AI 요청 구성': subBuilt });
    for (const p of parsed) {
      assert.strictEqual('piiMap' in p.json, false, `${p.json.id} 04_parse_ai 출력에 piiMap 잔존`);
      const aStr = JSON.stringify(p.json.analysis);
      assert.strictEqual(/\[(EMAIL|PHONE|SENDER|CUSTOMER)_\d+\]/.test(aStr), false, `${p.json.id} 미복원 토큰 잔존: ${aStr}`);
    }
    assert.strictEqual(parsed[0].json.analysis.company, '가나다인터내셔널');
    assert.strictEqual(parsed[0].json.analysis.sender_name, '이하은');
    assert.ok(parsed[1].json.analysis.other.includes('010-0000-1234'));
    assert.strictEqual(parsed[2].json.analysis.translation_ko.segments[0].src, 'Lucía Fernández');
    assert.strictEqual(parsed[3].json.analysis.company, '데일리포레');

    const judged = runNode('06_judge.js', parsed);
    for (const j of judged) assert.strictEqual('piiMap' in j.json, false, `${j.json.id} 06_judge 출력에 piiMap 잔존`);
    const drafted = runNode('07_drafts.js', judged);
    const cust = runNode('11_customer.js', [], {
      '초안 생성': drafted,
      '고객 목록 조회': seedCustomers.map((json) => ({ json })),
      '문의 이력 조회': [],
    });
    const custById = Object.fromEntries(cust.map((x) => [x.json.id, x.json.customer.status]));
    assert.strictEqual(custById.F04, '기존 고객');
    assert.strictEqual(custById.F11, '기존 고객');
    assert.strictEqual(custById.F01, '신규 고객 후보');
    assert.strictEqual(custById.F06, '확인 필요');
  });

  // ── 2b. fake-openai.js 실배선 호환 검증 (로컬 http://localhost:4010/v1) ──
  await test('K-34 fake-openai.js 로컬 배선 호환 + 04_parse_ai/06_judge 무결성 확인', async () => {
    const child = spawn(process.execPath, [path.join(__dirname, 'fake-openai.js')], { stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('fake-openai start timeout')), 4000);
      child.stdout.on('data', (d) => {
        if (String(d).includes('http://localhost:4010/v1')) { clearTimeout(t); resolve(); }
      });
      child.on('exit', (code) => { clearTimeout(t); reject(new Error(`fake-openai exited ${code}`)); });
    });
    try {
      let items = ['F01', 'F04', 'F06'].map((id) => ({ json: { ...byId[id], llm: { enabled: true, baseUrl: 'http://localhost:4010/v1', model: 'gpt-4o-mini' } } }));
      items = runNode('01_cleanse.js', items);
      items = runNode('02_attachment_scan.js', items);
      const built = runNode('03_build_ai_request.js', seedCustomers.map((json) => ({ json })), { '첨부 스캔': items });
      const resps = [];
      for (const b of built) {
        const res = await postJson(b.json.openaiUrl, { Authorization: 'Bearer sk-fake-test' }, b.json.openaiRequest);
        assert.strictEqual(res.status, 200, `${b.json.id} fake-openai 200 응답 실패`);
        resps.push({ json: res.json });
      }
      const parsed = runNode('04_parse_ai.js', resps, { 'AI 요청 구성': built });
      for (const p of parsed) assert.strictEqual('piiMap' in p.json, false);
      const judged = runNode('06_judge.js', parsed);
      assert.strictEqual(Array.isArray(judged[0].json.judgement.conflicts), true);
      assert.strictEqual('piiMap' in judged[0].json, false);
      const extById = Object.fromEntries(judged.map((x) => [x.json.id, x.json.extracted['고객사명']]));
      assert.strictEqual(extById.F01, '올리브앤코', 'fake-openai가 메일별 회사명(F01)을 추출해야 함');
      assert.strictEqual(extById.F04, '가나다인터내셔널', 'fake-openai가 [CUSTOMER_1]을 유지해 복원되어야 함');
      assert.strictEqual(extById.F06, '(누락)', 'fake-openai가 회사명 없는 메일(F06)은 (누락)을 반환해야 함');
    } finally {
      child.kill('SIGTERM');
    }
  });

  // ── 3. K-20 / K-21 / K-18: F13 점 날짜, F01 일정 보강, F08 고객사 미기재, F11 대분류 ──
  await test('K-20/K-21/K-18 F13 점 날짜 유지 · F01 일정 보강 · F08 고객사 자리 보정 · F11 대분류 정규화', () => {
    const prep = (id) => {
      let it = [{ json: { ...byId[id], llm: { enabled: true } } }];
      it = runNode('01_cleanse.js', it);
      it = runNode('02_attachment_scan.js', it);
      return it[0].json;
    };

    // F13: 원문 첨부 2026.11.27 → 요약 "1차 샘플 2026-11-27 요청" 삭제되지 않음
    const f13Base = prep('F13');
    const f13In = {
      ...f13Base,
      piiMap: [{ token: '[SENDER_1]', value: '이하은' }], // mock 경로 piiMap 잔존 제거도 함께 확인
      analysis: {
        ...fixtureById.F13.analysis,
        summary: [
          '제형 개발 · 가나다인터내셔널 · 워터 립틴트(데이 블러쉬 워터틴트)',
          '가볍게 발리고 착색 지속력 우수, 건조함 최소화 / 체리레드·칠리브릭 2종 / 보습·물든 듯한 생기 립',
          '1차 샘플 2026-11-27 요청, 용기는 기존 립밤 용기 계열 별도 협의',
        ],
      },
    };
    const f13Out = runNode('06_judge.js', [{ json: f13In }])[0].json;
    assert.strictEqual('piiMap' in f13Out, false, '06_judge piiMap 제거 실패');
    assert.ok(f13Out.summary[2].includes('1차 샘플 2026-11-27 요청'), `F13 점 날짜 구절 삭제됨: ${f13Out.summary[2]}`);
    assert.strictEqual(f13Out.judgement.checks.some((c) => c.includes('2026-11-27')), false);

    // F01: summary에 날짜가 누락된 LLM 응답 → summary[2]에 "희망일 2026-12-18" 보강 + checks 기록
    const f01Base = prep('F01');
    const f01Out = runNode('06_judge.js', [{ json: { ...f01Base, analysis: fixtureById.F01.analysis } }])[0].json;
    assert.ok(f01Out.summary[2].includes('희망일 2026-12-18'), `F01 일정 보강 누락: ${f01Out.summary[2]}`);
    assert.ok(f01Out.summary[2].length <= 90, `F01 요약 3줄 과도하게 김: ${f01Out.summary[2].length}자`);
    assert.ok(f01Out.judgement.checks.some((c) => c.includes('희망일 2026-12-18')), 'F01 일정 보강 checks 누락');

    // F08: 고객사 누락인데 summary[0] 가운데가 "쿠션 팩트" → "고객사 미기재"로 교정 + checks 기록
    const f08Base = prep('F08');
    const f08Out = runNode('06_judge.js', [{ json: { ...f08Base, analysis: fixtureById.F08.analysis } }])[0].json;
    assert.strictEqual(f08Out.summary[0], '용기 소싱 · 고객사 미기재 · 쿠션 용기');
    assert.ok(f08Out.judgement.checks.some((c) => c.includes('고객사 자리 보정')), 'F08 고객사 보정 checks 누락');

    // F11: 제품 분류 "기초 / 밤" → "스킨케어 / 밤" 정규화 + checks 기록
    const f11Base = prep('F11');
    const f11Out = runNode('06_judge.js', [{ json: { ...f11Base, analysis: fixtureById.F11.analysis } }])[0].json;
    assert.strictEqual(f11Out.extracted['제품 분류'], '스킨케어 / 밤');
    assert.ok(f11Out.judgement.checks.some((c) => c.includes('대분류 정규화') && c.includes('기초 / 밤')), 'F11 대분류 checks 누락');

    // 바디케어 / 헤어케어 동의어 정규화 추가 확인
    const f14Base = prep('F14');
    const f14Out = runNode('06_judge.js', [{
      json: { ...f14Base, analysis: { ...fixtureById.F14.analysis, product_category: '바디케어 / 젤' } },
    }])[0].json;
    assert.strictEqual(f14Out.extracted['제품 분류'], '바디 / 젤');
  });

  // ── 4. K-28 / K-29: F16 모호 품목+일정 초안, F09 인사말 중복 제거, 본문↔첨부 불일치 ──
  await test('K-28/K-29 F16 모호 품목+일정 초안 · F09 인사말 중복 제거 · 본문↔첨부 불일치 노랑+확인 초안', () => {
    const prep = (id) => {
      let it = [{ json: { ...byId[id], llm: { enabled: true } } }];
      it = runNode('01_cleanse.js', it);
      it = runNode('02_attachment_scan.js', it);
      return it[0].json;
    };

    // F16: (모호: 토너패드 / 미스트) + productUndecided=true 여도 품목 확인 + 일정 확인 모두 포함
    const f16J = runNode('06_judge.js', [{ json: { ...prep('F16'), analysis: fixtureById.F16.analysis } }]);
    const f16D = runNode('07_drafts.js', f16J)[0].json;
    assert.strictEqual(f16D.judgement.signal, '노랑');
    assert.strictEqual(f16D.draft.kind, '고객사 정보 확인 요청');
    assert.ok(f16D.draft.bodyKo.includes('토너패드 / 미스트 중 진행하실 품목'), `F16 품목 질문 누락:\n${f16D.draft.bodyKo}`);
    assert.ok(f16D.draft.bodyKo.includes('희망 일정'), `F16 희망 일정 질문 누락:\n${f16D.draft.bodyKo}`);

    // F18: 용기 소싱 + (누락: 내용물 미정) → 초록(용기 선검토 대상) + 담당자 전달 요약
    const f18J = runNode('06_judge.js', [{ json: { ...prep('F18'), analysis: fixtureById.F18.analysis } }]);
    const f18D = runNode('07_drafts.js', f18J)[0].json;
    assert.strictEqual(f18D.judgement.signal, '초록');
    assert.ok(f18D.judgement.reasons.some((r) => r.includes('용기 선검토 대상')));
    assert.strictEqual(f18D.draft.kind, '담당자 전달 요약');

    // F09: 초록 + 상대 기한("12월 말") → 담당자 전달 요약 생성 (희망 일정 확인 회신으로 빠지지 않음)
    const f09J = runNode('06_judge.js', [{ json: { ...prep('F09'), analysis: fixtureById.F09.analysis } }]);
    const f09D = runNode('07_drafts.js', f09J)[0].json;
    assert.strictEqual(f09D.judgement.signal, '초록');
    assert.strictEqual(f09D.draft.kind, '담당자 전달 요약');

    // 부서명 인사말 중복 제거 회귀 검증: 노랑 고객 회신에서 "베이프리" + "베이프리 디자인기획팀 (담당자명 미기재)" → 중복 없이 "안녕하세요, 베이프리 디자인기획팀 담당자님."
    const deptYellowJ = runNode('06_judge.js', [{
      json: { ...prep('F09'), analysis: { ...fixtureById.F09.analysis, product_category: '(누락)' } },
    }]);
    const deptYellowD = runNode('07_drafts.js', deptYellowJ)[0].json;
    assert.strictEqual(deptYellowD.judgement.signal, '노랑');
    assert.strictEqual(deptYellowD.draft.kind, '고객사 정보 확인 요청');
    assert.ok(deptYellowD.draft.bodyKo.startsWith('안녕하세요, 베이프리 디자인기획팀 담당자님.'), `인사말 중복:\n${deptYellowD.draft.bodyKo.split('\n')[0]}`);
    assert.strictEqual(deptYellowD.draft.bodyKo.includes('베이프리 베이프리'), false);

    // 본문↔첨부 불일치: 필수값 완비여도 conflicts 있으면 노랑 + 고객 확인 초안 (한/영)
    const conflictIn = {
      ...prep('F05'),
      analysis: {
        ...fixtureById.F05.analysis,
        conflicts: ['용량: 본문 100mL vs 첨부 80mL', '납기: 본문 2027-01-15 vs 첨부 2027-02-01'],
      },
    };
    const conflictJ = runNode('06_judge.js', [{ json: conflictIn }]);
    const conflictD = runNode('07_drafts.js', conflictJ)[0].json;
    assert.strictEqual(conflictD.judgement.signal, '노랑');
    assert.deepStrictEqual(conflictD.judgement.conflicts, ['용량: 본문 100mL vs 첨부 80mL', '납기: 본문 2027-01-15 vs 첨부 2027-02-01']);
    assert.ok(conflictD.judgement.reasons.some((r) => r.includes('본문·첨부 불일치')));
    assert.strictEqual(conflictD.draft.kind, '고객사 정보 확인 요청');
    assert.ok(conflictD.draft.bodyKo.includes('본문과 첨부파일의 내용이 서로 다른 항목 확인'));
    assert.ok(conflictD.draft.bodyKo.includes('용량: 본문 100mL vs 첨부 80mL'));
    assert.ok(conflictD.draft.bodyCustomer.includes('conflicting details'));
  });

  // ── 5. K-30: pdf-parse 미설치 vs 깨진 PDF vs DRM/암호 ZIP vs F10 첨부 누락 4종 구분 ──
  await test('K-30 pdf-parse 미설치 · 깨진 PDF · DRM/암호 ZIP · F10 첨부 누락 4종 구분 확인', async () => {
    // 1) F15, F18 정상 PDF (%PDF 시그니처) + pdf-parse 미설치 → systemError 분리, hasBlocking=false, 빨강 오판 없음
    //    npm install 여부와 무관하게 같은 경로를 보도록 pdf-parse require만 '미설치'로 만들어 첨부를 다시 읽는다
    const Module = require('module');
    const readWithoutPdfParse = async (a) => {
      const origLoad = Module._load;
      Module._load = function (req, ...rest) {
        if (/^pdf-parse(\/|$)/.test(req)) throw Object.assign(new Error(`Cannot find module '${req}'`), { code: 'MODULE_NOT_FOUND' });
        return origLoad.call(this, req, ...rest);
      };
      try { return await readAttachment(attachmentPath(a.storedFile), a.name); } finally { Module._load = origLoad; }
    };
    for (const id of ['F15', 'F18']) {
      const loaded = byId[id].attachments[0];
      // 설치된 환경이면 실제 추출이 돼야 한다 (미설치 환경이면 systemError)
      assert.ok(loaded.text || (loaded.systemError || '').includes('pdf-parse'), `${id} 설치 상태 추출 결과 이상`);
      const att = await readWithoutPdfParse(loaded);
      assert.strictEqual(att.extractError, null, `${id} extractError는 null이어야 함`);
      assert.ok(att.systemError && att.systemError.includes('pdf-parse'), `${id} systemError 기록 누락`);
      let it = runNode('01_cleanse.js', [{ json: { ...byId[id], attachments: [att], llm: { enabled: false } } }]);
      it = runNode('02_attachment_scan.js', it);
      const scan = it[0].json.attachmentScan;
      assert.strictEqual(scan.hasBlocking, false, `${id} hasBlocking은 false여야 함`);
      assert.strictEqual(scan.results[0].status, '정상');
      assert.strictEqual(scan.results[0].systemError, true);
      assert.strictEqual(scan.systemErrors.length, 1);
      it = runNode('05_mock_analyze.js', it);
      it = runNode('06_judge.js', it);
      assert.notStrictEqual(it[0].json.judgement.signal, '빨강', `${id} 빨강 오판 발생`);
      if (id === 'F15') assert.strictEqual(it[0].json.judgement.signal, '초록');
      if (id === 'F18') assert.strictEqual(it[0].json.judgement.signal, '초록');
    }

    // 2) 진짜 깨진 PDF (%PDF 시그니처 없음) → 손상(빨강)
    const tmpBrokenPdf = path.join(os.tmpdir(), `kolmar-broken-${Date.now()}.pdf`);
    fs.writeFileSync(tmpBrokenPdf, 'NOT_A_REAL_PDF_CORRUPTED_DATA');
    try {
      const brokenAtt = await readAttachment(tmpBrokenPdf, 'broken.pdf');
      const brokenMail = {
        id: 'TEST_BROKEN_PDF', subject: '테스트', from: { name: '홍길동', email: 'a@b.example', raw: '홍길동 <a@b.example>' },
        dateRaw: '2026-12-01 (화) 10:00', declaredAttachments: ['broken.pdf'], body: '첨부 확인 부탁드립니다.',
        attachments: [brokenAtt],
      };
      const scanned = runNode('02_attachment_scan.js', runNode('01_cleanse.js', [{ json: brokenMail }]))[0].json;
      assert.strictEqual(scanned.attachmentScan.hasBlocking, true);
      assert.strictEqual(scanned.attachmentScan.results[0].status, '손상');
      assert.strictEqual(scanned.attachmentScan.results[0].issue, '파일 손상');
    } finally {
      fs.unlinkSync(tmpBrokenPdf);
    }

    // 3) DRM 엑셀(F11) + 암호 ZIP(F17) + 손상 엑셀(F20) → 각각 잠금/손상(빨강)
    for (const [id, expStatus, expIssue] of [['F11', '잠금', 'DRM 암호화'], ['F17', '잠금', '암호 설정 ZIP'], ['F20', '손상', '파일 손상']]) {
      const scanned = runNode('02_attachment_scan.js', runNode('01_cleanse.js', [{ json: byId[id] }]))[0].json;
      assert.strictEqual(scanned.attachmentScan.hasBlocking, true, `${id} hasBlocking`);
      assert.strictEqual(scanned.attachmentScan.results[0].status, expStatus, `${id} status`);
      assert.strictEqual(scanned.attachmentScan.results[0].issue, expIssue, `${id} issue`);
    }

    // 4) F10 첨부 누락 → hasBlocking=false, mentionedButMissing=true → 노랑
    const f10Scan = runNode('02_attachment_scan.js', runNode('01_cleanse.js', [{ json: byId.F10 }]))[0].json;
    assert.strictEqual(f10Scan.attachmentScan.hasBlocking, false);
    assert.strictEqual(f10Scan.attachmentScan.mentionedButMissing, true);
    const f10J = runNode('06_judge.js', runNode('05_mock_analyze.js', [{ json: f10Scan }]))[0].json;
    assert.strictEqual(f10J.judgement.signal, '노랑');
    assert.strictEqual(f10J.judgement.attachmentMissing, true);
  });

  // ── 6. K-25: mail.html 긴급순 정렬 실제 코드 검증 ──
  await test('K-25 mail.html 긴급순 정렬 (동순위 오래된 순 + F08/F11 보통·여유 상위 배치) + 시간순은 받은 시각 최신 순만', () => {
    const htmlSrc = fs.readFileSync(MAIL_HTML_PATH, 'utf8');
    // mail.html에서 실제 urgent 정렬 블록과 날짜 헬퍼를 추출해 직접 실행
    const dueMatch = htmlSrc.match(/function dueDateOf\(r\) \{[\s\S]*?\n\}/);
    const ddMatch = htmlSrc.match(/function todayDday\(r\) \{[\s\S]*?\n\}/);
    const sortMatch = htmlSrc.match(/if \(chipsOn\) \{([\s\S]*?)\n  \}\n  \/\/ 신호등 탭/);
    assert.ok(dueMatch && ddMatch && sortMatch, 'mail.html 정렬 블록 추출 실패');

    const runSort = new Function('items', 'todayFixed', 'sortMode', `
      const kstToday = () => todayFixed;
      ${dueMatch[0]}
      ${ddMatch[0]}
      const ui = { sort: sortMode };
      const chipsOn = true;
      if (chipsOn) {${sortMatch[1]}
      }
      return items;
    `);
    const runUrgentSort = (items, today) => runSort(items, today, 'urgent');

    // 1) 같은 D-day 동순위 → 먼저 받은 메일(오래된 receivedAt)이 위
    const tieItems = [
      { id: 'LATE', receivedAt: '2026-11-15 10:00', judgement: { priority: { dueDate: '2026-12-18', urgentExpressions: [] } } },
      { id: 'EARLY', receivedAt: '2026-11-09 10:00', judgement: { priority: { dueDate: '2026-12-18', urgentExpressions: [] } } },
    ];
    const tieSorted = runUrgentSort(tieItems, '2026-12-10').map((x) => x.id);
    assert.deepStrictEqual(tieSorted, ['EARLY', 'LATE'], `동순위 정렬 오류: ${tieSorted}`);

    // 2) 전체 구간 순서: 긴급(D≤14) → 날짜 없는 긴급 표현(F08, F11) → 보통/여유(D>14) → 일반 일정 미정
    const mixedItems = [
      { id: 'NO_DATE_LATE', receivedAt: '2026-11-19 10:00', judgement: { priority: { dueDate: null, dueType: '없음', urgentExpressions: [] } } },
      { id: 'RELAX_F06', receivedAt: '2026-11-12 09:05', judgement: { priority: { dueDate: '2027-01-29', dueType: '명시', urgentExpressions: [] } } },
      { id: 'NORMAL_F14', receivedAt: '2026-11-19 12:13', judgement: { priority: { dueDate: '2026-12-30', dueType: '명시', urgentExpressions: [] } } },
      { id: 'URG_NODATE_F11', receivedAt: '2026-11-16 17:40', judgement: { priority: { dueDate: null, dueType: '없음', urgentExpressions: ['급해서'] } } },
      { id: 'URG_NODATE_F08', receivedAt: '2026-11-11 22:48', judgement: { priority: { dueDate: null, dueType: '없음', urgentExpressions: ['급합니다'] } } },
      { id: 'URG_D8_F01', receivedAt: '2026-11-09 10:14', judgement: { priority: { dueDate: '2026-12-18', dueType: '명시', urgentExpressions: [] } } },
      { id: 'URG_OVER_F13', receivedAt: '2026-11-18 10:03', judgement: { priority: { dueDate: '2026-11-27', dueType: '명시', urgentExpressions: ['급합니다'] } } },
      { id: 'NO_DATE_EARLY', receivedAt: '2026-11-11 09:15', judgement: { priority: { dueDate: null, dueType: '상대', urgentExpressions: [] } } },
    ];
    const sortedIds = runUrgentSort(mixedItems, '2026-12-10').map((x) => x.id);
    assert.deepStrictEqual(sortedIds, [
      'URG_OVER_F13',
      'URG_D8_F01',
      'URG_NODATE_F08',
      'URG_NODATE_F11',
      'NORMAL_F14',
      'RELAX_F06',
      'NO_DATE_EARLY',
      'NO_DATE_LATE',
    ], `긴급순 전체 순서 불일치: ${sortedIds.join(' > ')}`);

    // 709줄 주석 갱신 확인
    assert.ok(htmlSrc.includes('동순위는 모두 먼저 받은 메일 순'), 'mail.html 긴급순 주석 갱신 확인');

    // 3) 시간순: 받은 시각 최신 순만 — 기한 지남(F13)·D-3 이내 긴급 메일도 위로 고정하지 않는다
    //    받은편지함·별표·승인 대기는 모두 같은 chipsOn 정렬 블록을 탄다 (folders()의 kind 'mail'·'notif')
    const timeItems = [...mixedItems,
      { id: 'URG_D2', receivedAt: '2026-11-10 08:00', judgement: { priority: { dueDate: '2026-12-12', dueType: '명시', urgentExpressions: [] } } }];
    const timeIds = runSort(timeItems, '2026-12-10', 'time').map((x) => x.id);
    assert.deepStrictEqual(timeIds, [
      'NORMAL_F14', 'NO_DATE_LATE', 'URG_OVER_F13', 'URG_NODATE_F11', 'RELAX_F06',
      'URG_NODATE_F08', 'NO_DATE_EARLY', 'URG_D2', 'URG_D8_F01',
    ], `시간순 순서 불일치: ${timeIds.join(' > ')}`);
    const fldSrc = htmlSrc.match(/function folders\(\) \{[\s\S]*?\n\}/)[0];
    for (const id of ['inbox', 'starred', 'approve']) assert.match(fldSrc, new RegExp(`id: '${id}'[^\\n]*kind: (sales \\? 'mail' : 'notif'|'mail')`), `${id} 폴더가 같은 정렬 규칙을 타지 않음`);
    assert.ok(!/const hot = /.test(htmlSrc) && htmlSrc.includes('시간순 = 받은 시각 최신 순만'), 'mail.html 시간순 긴급 고정 제거·주석 갱신 확인');
  });

  // ── 7. 후속 보완 ①: mail.html delivered 표시 반영 및 '실제 발송'·✅ 제거 ──
  await test('후속 보완 ① mail.html delivered 분기(발송 완료/미발송/승인 완료 · 미발송) + 구형 데이터 호환 + "실제 발송"·✅ 제거', () => {
    const htmlSrc = fs.readFileSync(MAIL_HTML_PATH, 'utf8');
    assert.strictEqual(htmlSrc.includes('실제 메일은 발송되지 않고'), false, '"실제 메일은 발송되지 않고" 문구가 남아 있음');
    assert.strictEqual(htmlSrc.includes('실제 발송'), false, '"실제 발송" 문구가 mail.html에 남아 있음');
    assert.strictEqual(htmlSrc.includes('✅'), false, '✅ 체크 아이콘이 mail.html에 남아 있음');
    assert.strictEqual(htmlSrc.includes("n.delivered === true ? '발송 완료' : '미발송'"), true, 'notif/sent delivered 분기 누락');
    assert.strictEqual(htmlSrc.includes('발송 시뮬레이션</span>'), false, '하드코딩된 발송 시뮬레이션 문구 잔존');
    assert.strictEqual(htmlSrc.includes("email: 'jihoon.kim@kolmar-test.example'"), true, 'STAFF S01 가상 주소 반영 누락');

    // rvTag, sentReplyBox, approvalBox 실제 함수 추출·실행 검증
    const rvTagSrc = htmlSrc.match(/function rvTag\(r\) \{[\s\S]*?\n\}/);
    const composeCardSrc = htmlSrc.match(/function composeCard\([\s\S]*?\n\}/);
    const sentReplySrc = htmlSrc.match(/function sentReplyBox\(r, t = 'main'\) \{[\s\S]*?\n\}/);
    const approvalSrc = htmlSrc.match(/function approvalBox\(r\) \{[\s\S]*?\n\}/);
    assert.ok(rvTagSrc && composeCardSrc && sentReplySrc && approvalSrc, 'mail.html 함수 추출 실패');

    const helpers = new Function(`
      const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const rv = (r) => r.review || { type: '고객 회신', status: '초안' };
      const dateRv = (r) => (r.review && r.review.dateReply) || null;
      const pendingDate = () => false;
      const pendingApproval = (r) => rv(r).type === '전달 승인' && rv(r).status === '승인 대기';
      const chip = (t) => '<span class="chip">' + esc(t) + '</span>';
      const REPLY_IC = () => '';
      const SEND_IC = '';
      const ui = { edits: {} };
      const fwdDraft = () => ({ subject: '', body: '' });
      const fwdIncluded = () => '';
      const newMailBtn = () => '';
      const addrStr = (t) => t.email;
      ${composeCardSrc[0]}
      ${rvTagSrc[0]}
      ${sentReplySrc[0]}
      ${approvalSrc[0]}
      return { rvTag, sentReplyBox, approvalBox };
    `)();

    // 1) 고객 회신 delivered=false → "승인 완료 · 미발송" 유지
    const replyNotSent = {
      review: {
        type: '고객 회신', status: '발송 완료', sentAt: '2026-12-10T01:00:00Z',
        sent: { to: 'a@b.example', subject: '회신', body: '본문', delivered: false, deliveredAt: null, delivery: '미발송(SMTP 미설정)' },
      },
    };
    assert.ok(helpers.rvTag(replyNotSent).includes('승인 완료 · 미발송'), `rvTag(미발송): ${helpers.rvTag(replyNotSent)}`);
    assert.ok(helpers.sentReplyBox(replyNotSent).includes('승인 완료 · 미발송'), `sentReplyBox(미발송): ${helpers.sentReplyBox(replyNotSent)}`);

    // 2) 고객 회신 delivered=true → "전송 완료" / "고객 회신 발송 완료" ("실제 발송" 문구 없음)
    const replySent = {
      review: {
        type: '고객 회신', status: '발송 완료', sentAt: '2026-12-10T01:00:00Z',
        sent: { to: 'a@partner.example', subject: '회신', body: '본문', delivered: true, deliveredAt: '2026-12-10T01:00:02Z', delivery: 'n8n SMTP 실제 발송' },
      },
    };
    assert.ok(helpers.rvTag(replySent).includes('전송 완료') && !helpers.rvTag(replySent).includes('실제'), `rvTag(발송 완료): ${helpers.rvTag(replySent)}`);
    const sentReplyHtml = helpers.sentReplyBox(replySent);
    assert.ok(sentReplyHtml.includes('고객 회신 발송 완료') && !sentReplyHtml.includes('실제 발송'), `sentReplyBox(발송 완료): ${sentReplyHtml}`);

    // 3) 고객 회신 구형 데이터(delivered 필드 없음) → 깨지지 않고 기존 문구 유지
    const replyLegacy = {
      review: {
        type: '고객 회신', status: '발송 완료', sentAt: '2026-12-10T01:00:00Z',
        sent: { to: 'a@b.example', subject: '회신', body: '본문', delivery: '기록됨' },
      },
    };
    assert.ok(helpers.rvTag(replyLegacy).includes('전송 완료'));
    assert.ok(helpers.sentReplyBox(replyLegacy).includes('고객 회신 발송 완료'));

    // 4) 담당자 전달 approvalBox & rvTag: delivered=true / false / undefined ("실제 발송"·✅ 없음)
    const makeFwd = (extraNotif) => ({
      review: { type: '전달 승인', status: '전달 완료', edited: false },
      notification: {
        to: [{ id: 'S02', name: '이수민', role: '제형 개발 담당자', email: 'sumin.lee@kolmar-test.example' }],
        cc: [], sentAt: '2026-12-10T01:00:00Z', ...extraNotif,
      },
    });
    const fwdOk = makeFwd({ delivered: true, deliveredAt: '2026-12-10T01:00:01Z' });
    const fwdNo = makeFwd({ delivered: false, deliveredAt: null, notSentReason: 'SMTP 미설정' });
    const fwdLegacy = makeFwd({});
    assert.ok(helpers.rvTag(fwdOk).includes('전달 완료') && !helpers.rvTag(fwdOk).includes('실제'));
    const fwdOkHtml = helpers.approvalBox(fwdOk);
    assert.ok(fwdOkHtml.includes('발송했습니다') && !fwdOkHtml.includes('실제') && !fwdOkHtml.includes('✅'), fwdOkHtml);
    assert.ok(helpers.rvTag(fwdNo).includes('승인 완료 · 미발송'));
    assert.ok(helpers.approvalBox(fwdNo).includes('미발송') && helpers.approvalBox(fwdNo).includes('SMTP 미설정'));
    assert.ok(helpers.rvTag(fwdLegacy).includes('전달 완료'));
    const fwdLegacyHtml = helpers.approvalBox(fwdLegacy);
    assert.ok(fwdLegacyHtml.includes('전달했습니다') && !fwdLegacyHtml.includes('✅'), fwdLegacyHtml);

    // 5) 영업 자동 알림(salesAlert)은 담당자 전달(notification)과 따로 표시 ('담당자 확인 요청' 라벨 + 초록/노랑·빨강 문구 + 툴팁 시각)
    const saSrc = htmlSrc.match(/function salesAlertRow\(r\) \{[\s\S]*?\n\}/);
    assert.ok(saSrc && /\$\{salesAlertRow\(r\)\}/.test(htmlSrc), 'mail.html 영업 알림 표시 누락');
    const salesAlertRow = new Function('esc', `${saSrc[0]}; return salesAlertRow;`)((s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'));
    const bodyOf = (html) => (html.match(/<span class="wv"[^>]*>([\s\S]*?)<\/span>/) || [])[1] || '';
    const titleOf = (html) => (html.match(/title="([^"]*)"/) || [])[1] || '';
    const baseSent = { delivered: true, deliveredAt: '2026-12-10T01:00:02Z', delivery: '영업 자동 알림 — n8n SMTP 실제 발송 (sales@kolmar-test.example)', notSentReason: '' };

    const saFwd = salesAlertRow({ salesAlert: baseSent, review: { type: '전달 승인' }, notification: { delivered: false } });
    assert.ok(saFwd.includes('담당자 확인 요청') && !saFwd.includes(' err'), saFwd);
    assert.strictEqual(bodyOf(saFwd), '알림 발송 완료 · 문의 내용을 검토한 후 담당자 전달 여부를 결정해 주세요.');
    assert.ok(!bodyOf(saFwd).includes('2026. 12. 10.'), '본문에 중복 시각을 넣지 않는다');
    assert.ok(titleOf(saFwd).includes('n8n SMTP 실제 발송') && titleOf(saFwd).includes('2026. 12. 10.'), `툴팁에 delivery·KST 시각 포함: ${titleOf(saFwd)}`);

    const saGreenFallback = salesAlertRow({ salesAlert: baseSent, judgement: { signal: '초록' } });
    assert.strictEqual(bodyOf(saGreenFallback), '알림 발송 완료 · 문의 내용을 검토한 후 담당자 전달 여부를 결정해 주세요.');

    const saReply = salesAlertRow({ salesAlert: baseSent, review: { type: '고객 회신' }, judgement: { signal: '노랑' } });
    assert.ok(saReply.includes('담당자 확인 요청') && !saReply.includes(' err'), saReply);
    assert.strictEqual(bodyOf(saReply), '알림 발송 완료 · 문의 내용을 검토한 후 고객 회신 여부를 결정해 주세요.');
    assert.ok(!bodyOf(saReply).includes('2026. 12. 10.'), '본문에 중복 시각을 넣지 않는다');
    assert.ok(titleOf(saReply).includes('n8n SMTP 실제 발송') && titleOf(saReply).includes('2026. 12. 10.'), `툴팁에 delivery·KST 시각 포함: ${titleOf(saReply)}`);

    const saRed = salesAlertRow({ salesAlert: baseSent, judgement: { signal: '빨강' } });
    assert.strictEqual(bodyOf(saRed), '알림 발송 완료 · 문의 내용을 검토한 후 고객 회신 여부를 결정해 주세요.');

    const saNo = salesAlertRow({ salesAlert: { delivered: false, deliveredAt: null, notSentReason: 'SMTP 미설정' }, notification: { delivered: true } });
    assert.ok(saNo.includes('담당자 확인 요청') && bodyOf(saNo) === '미발송 — SMTP 미설정' && !saNo.includes(' err'), saNo);
    const saSkip = salesAlertRow({ salesAlert: { delivered: false, deliveredAt: null, notSentReason: '테스트 실행 — 알림 생략', delivery: '영업 자동 알림 — 미발송(테스트 실행 — 알림 생략)' } });
    assert.ok(bodyOf(saSkip) === '미발송 — 테스트 실행 — 알림 생략' && !saSkip.includes(' err'), saSkip);
    assert.ok(salesAlertRow({ salesAlert: { delivered: false, notSentReason: '발송 실패: timeout' } }).includes(' err'));
    assert.strictEqual(salesAlertRow({ notification: { delivered: true } }), '', 'salesAlert 없는 예전 결과는 표시 안 함');
  });

  // ── 8. 후속 보완 ②: 예전에 쓰던 실제 Gmail 계정 주소 잔여 0건 확인 ──
  await test('후속 보완 ② 트랙 A 소유 파일 및 test_live·fixtures에서 예전 실제 Gmail 계정 잔여 0건 확인', () => {
    const testLiveDir = path.join(APP_DIR, 'test_live');
    const liveMdFiles = fs.readdirSync(testLiveDir).filter((f) => f.endsWith('.md')).map((f) => path.join(testLiveDir, f));
    const targets = [
      path.join(APP_DIR, 'server', 'mailbox.js'),
      path.join(CODE_DIR, '07_drafts.js'),
      MAIL_HTML_PATH,
      FIXTURE_PATH,
      ...liveMdFiles,
    ];
    for (const filePath of targets) {
      const content = fs.readFileSync(filePath, 'utf8');
      assert.strictEqual(OLD_GMAIL_ID.test(content), false, `예전 실제 Gmail 계정 잔존: ${path.relative(APP_DIR, filePath)}`);
    }
    assert.strictEqual(byId.F01.to.email, 'jihoon.kim@kolmar-test.example', 'mailbox.js SALES_INBOX 가상 주소 불일치');
    const f06Draft = runNode('07_drafts.js', runNode('06_judge.js', [{ json: { ...byId.F06, receivedAt: '2026-11-12 09:05', attachmentScan: { results: [], hasBlocking: false, mentionedButMissing: false }, analysis: fixtureById.F06.analysis } }]))[0].json.draft;
    assert.ok(f06Draft.bodyKo.includes('jihoon.kim@kolmar-test.example'), '07_drafts.js 서명 가상 주소 불일치');
  });

  // ── 9. 후속 보완 ③: mailbox.fromImap X-Kolmar-Id 충돌 및 첨부 덮어쓰기 근본 방지 ──
  await test('후속 보완 ③ mailbox.fromImap 동일 X-Kolmar-Id + 다른 messageId 충돌·첨부 덮어쓰기 방지', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kolmar-imap-test-'));
    const tmpState = path.join(tmpDir, 'results.json');
    const owners = new Map();
    const makePayload = (messageId, text, attContent) => ({
      messageId,
      headers: { 'x-kolmar-id': 'X-Kolmar-Id: F03', 'message-id': `Message-ID: ${messageId}`, date: 'Date: Fri, 14 Nov 2026 10:08:00 +0900' },
      from: '고객 <buyer@brand.example>',
      subject: '사양서 송부',
      text,
      attachments: [{ filename: 'spec.txt', base64: Buffer.from(attContent, 'utf8').toString('base64') }],
    });
    try {
      const m1 = await fromImap(makePayload('<msg-1@brand.example>', '첫 번째 메일', 'FIRST_ATTACHMENT_DATA'), { attDir: tmpDir, stateFile: tmpState, tagOwners: owners });
      const m2 = await fromImap(makePayload('<msg-2@brand.example>', '두 번째 메일', 'SECOND_ATTACHMENT_DATA'), { attDir: tmpDir, stateFile: tmpState, tagOwners: owners });

      assert.strictEqual(m1.id, 'F03', '첫 메일은 X-Kolmar-Id 그대로 유지');
      assert.notStrictEqual(m2.id, m1.id, '다른 messageId가 같은 X-Kolmar-Id를 덮어쓰면 안 됨');
      assert.match(m2.id, /^F03-[0-9A-F]{4}$/, `충돌 시 해시 접미사 형식 확인: ${m2.id}`);
      assert.notStrictEqual(m1.attachments[0].storedFile, m2.attachments[0].storedFile, '첨부 저장 파일명이 겹치면 안 됨');
      assert.strictEqual(fs.readFileSync(path.join(tmpDir, m1.attachments[0].storedFile), 'utf8'), 'FIRST_ATTACHMENT_DATA', '첫 메일 첨부 파일이 덮어써짐');
      assert.strictEqual(fs.readFileSync(path.join(tmpDir, m2.attachments[0].storedFile), 'utf8'), 'SECOND_ATTACHMENT_DATA', '둘째 메일 첨부 내용 불일치');

      // 동일 messageId 재처리는 멱등하게 원래 id 유지
      const m1Again = await fromImap(makePayload('<msg-1@brand.example>', '첫 번째 메일', 'FIRST_ATTACHMENT_DATA'), { attDir: tmpDir, stateFile: tmpState, tagOwners: owners });
      assert.strictEqual(m1Again.id, 'F03', '동일 messageId 재처리 시 기존 id 유지');
      assert.strictEqual(m1Again.attachments[0].storedFile, m1.attachments[0].storedFile, '동일 messageId 재처리 시 동일 파일 경로 유지');

      // 서버 재시작 시뮬레이션(빈 tagOwners + results.json에 m1 존재) + 트랙 B server.js 임시 방어 연동 확인
      fs.writeFileSync(tmpState, JSON.stringify({ results: [{ id: m1.id, messageId: m1.messageId }], pending: {} }));
      const m2AfterRestart = await fromImap(makePayload('<msg-2@brand.example>', '두 번째 메일', 'SECOND_AFTER_RESTART'), { attDir: tmpDir, stateFile: tmpState, tagOwners: new Map() });
      assert.strictEqual(m2AfterRestart.id, m2.id, '재시작 후에도 results.json 기준으로 충돌 감지');
      const serverWouldRename = [{ id: m1.id, messageId: m1.messageId }].some((r) => r.id === m2AfterRestart.id && r.messageId && r.messageId !== m2AfterRestart.messageId);
      assert.strictEqual(serverWouldRename, false, '트랙 B server.js 임시 방어와 중복 접미사 충돌 없음');

      // 기본 1인자 시그니처(fromImap(b)) 실경로 확인 후 생성된 임시 첨부 정리
      const live1 = await fromImap({
        messageId: '<t99-a@kolmar-test.example>',
        headers: { 'x-kolmar-id': 'X-Kolmar-Id: T99' },
        from: '테스터 <a@b.example>', subject: '테스트1', text: '본문1',
        attachments: [{ filename: 'a.txt', base64: Buffer.from('A_BODY').toString('base64') }],
      });
      const live2 = await fromImap({
        messageId: '<t99-b@kolmar-test.example>',
        headers: { 'x-kolmar-id': 'X-Kolmar-Id: T99' },
        from: '테스터 <a@b.example>', subject: '테스트2', text: '본문2',
        attachments: [{ filename: 'a.txt', base64: Buffer.from('B_BODY').toString('base64') }],
      });
      try {
        assert.strictEqual(live1.id, 'T99');
        assert.match(live2.id, /^T99-[0-9A-F]{4}$/);
        assert.strictEqual(fs.readFileSync(attachmentPath(live1.attachments[0].storedFile), 'utf8'), 'A_BODY');
        assert.strictEqual(fs.readFileSync(attachmentPath(live2.attachments[0].storedFile), 'utf8'), 'B_BODY');
      } finally {
        for (const m of [live1, live2]) {
          for (const a of m.attachments) {
            const p = attachmentPath(a.storedFile);
            if (p && fs.existsSync(p)) fs.unlinkSync(p);
          }
        }
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // ── 10. 후속 보완 ④: 04_parse_ai.js 오류 메시지 첫 줄만 유지 ──
  await test('후속 보완 ④ 04_parse_ai.js 멀티라인/스택 오류 입력 시 첫 줄만 반환 + 길이 제한', () => {
    const srcItems = [0, 1, 2, 3].map((idx) => ({
      json: {
        id: `ERR_${idx}`,
        openaiRequest: { model: 'gpt-5.4-mini' },
        openaiUrl: 'https://api.openai.com/v1/chat/completions',
        piiMap: [],
      },
    }));
    const longLine = 'E'.repeat(320);
    const errInputs = [
      { json: { error: '502 Bad Gateway\n    at TCPConnectWrap.afterConnect (node:net:1607:16)\n    at processTicks' } },
      { json: { error: { message: 'Rate limit reached\r\n    at AxiosError.from (axios.js:12:3)', stack: 'Error: Rate limit\n    at foo' } } },
      { json: { choices: [{ message: { content: '{broken json', refusal: null } }] } },
      { json: { error: `${longLine}\n    at stackLine (file.js:1:1)` } },
    ];
    const out = runNode('04_parse_ai.js', errInputs, { 'AI 요청 구성': srcItems });
    assert.strictEqual(out[0].json.analysis, null);
    assert.strictEqual(out[0].json.analysisMeta.error, '502 Bad Gateway');
    assert.strictEqual(out[1].json.analysisMeta.error, 'Rate limit reached');
    assert.strictEqual(/\r|\n/.test(out[2].json.analysisMeta.error), false, `JSON 파싱 오류에 줄바꿈 포함: ${out[2].json.analysisMeta.error}`);
    assert.ok(out[2].json.analysisMeta.error.length > 0 && out[2].json.analysisMeta.error.length <= 240);
    assert.strictEqual(/\r|\n/.test(out[3].json.analysisMeta.error), false);
    assert.strictEqual(out[3].json.analysisMeta.error.length, 240);
    assert.ok(out[3].json.analysisMeta.error.endsWith('…'));
    assert.deepStrictEqual(Object.keys(out[0].json.analysisMeta).sort(), ['engine', 'error', 'model', 'usage']);
  });

  // ── 11. 실측 버그 2건: [SENDER_1] 마스킹 부작용(F01·F05) + 아이디 환각 차단(F08) + 역회귀(F03·F06·F09·F15) ──
  await test('실측 버그 2건: F01·F05 [SENDER_1] 마스킹 부작용 복원/보정 + F08 아이디 환각 차단 + F03/F06/F09/F15 역회귀 + report.compareAll 일치', async () => {
    const prep = (id) => {
      let it = [{ json: { ...byId[id], llm: { enabled: true } } }];
      it = runNode('01_cleanse.js', it);
      it = runNode('02_attachment_scan.js', it);
      return it[0].json;
    };

    // 0) 03_build_ai_request.js SYSTEM 프롬프트 보강 & F05 영문 다중 단어 마스킹 과치환 없음 확인
    const f05Built = runNode('03_build_ai_request.js', [], { '첨부 스캔': [{ json: prep('F05') }] })[0].json;
    const sysPrompt = f05Built.openaiRequest.messages[0].content;
    assert.ok(sysPrompt.includes('[SENDER_1]') && sysPrompt.includes('실제 발신자(사람) 성명'), 'SYSTEM [SENDER_1] 실제 발신자 성명 규칙 누락');
    assert.ok(sysPrompt.includes('(담당자명 미기재)') && sysPrompt.includes('[SENDER_1]을 그대로'), 'SYSTEM sender_name [SENDER_1] 그대로 출력 규칙 누락');
    const f05UserText = f05Built.openaiRequest.messages[1].content[0].text;
    assert.strictEqual(f05UserText.includes('Emily Carter'), false, 'F05 Emily Carter 마스킹 누락');
    assert.ok(f05UserText.includes('[SENDER_1]'), 'F05 [SENDER_1] 토큰 누락');
    assert.ok(f05UserText.includes('Hana Botanics') && f05UserText.includes('cleansing balm'), 'F05 일반 영문 과치환 발생');

    // 1) F01 시나리오: m.from.name="윤지아" + LLM이 "브랜드기획팀 (담당자명 미기재)" 또는 "(누락)" 출력 → "윤지아" 복원
    const f01Base = prep('F01');
    const f01DeptOut = runNode('06_judge.js', [{
      json: { ...f01Base, analysis: { ...fixtureById.F01.analysis, sender_name: '브랜드기획팀 (담당자명 미기재)' } },
    }])[0].json;
    assert.strictEqual(f01DeptOut.extracted['발신자명'], '윤지아', `F01 담당자명 미기재 복원 실패: ${f01DeptOut.extracted['발신자명']}`);
    assert.strictEqual(f01DeptOut.judgement.signal, '초록');
    assert.ok(f01DeptOut.judgement.checks.some((c) => c.includes('윤지아') && c.includes('복원')), 'F01 복원 checks 기록 누락');

    const f01MissOut = runNode('06_judge.js', [{
      json: { ...f01Base, analysis: { ...fixtureById.F01.analysis, sender_name: '(누락)' } },
    }])[0].json;
    assert.strictEqual(f01MissOut.extracted['발신자명'], '윤지아', `F01 (누락) 복원 실패: ${f01MissOut.extracted['발신자명']}`);

    // 2) F05 시나리오: m.from.name="Emily Carter" + LLM이 "에밀리 (Emily)" / "Emily" / "에밀리 카터 (Emily)" / "에밀리" 출력 → Emily Carter 반영
    const f05Base = prep('F05');
    const f05ShortOut = runNode('06_judge.js', [{
      json: { ...f05Base, analysis: { ...fixtureById.F05.analysis, sender_name: '에밀리 (Emily)' } },
    }])[0].json;
    assert.strictEqual(f05ShortOut.extracted['발신자명'], 'Emily Carter', `F05 축약 보정 실패: ${f05ShortOut.extracted['발신자명']}`);
    assert.strictEqual(f05ShortOut.judgement.signal, '초록');
    assert.ok(f05ShortOut.judgement.checks.some((c) => c.includes('Emily Carter') && c.includes('보정')), 'F05 보정 checks 기록 누락');

    for (const badName of ['Emily', '에밀리', '에밀리 카터 (Emily)']) {
      const o = runNode('06_judge.js', [{
        json: { ...f05Base, analysis: { ...fixtureById.F05.analysis, sender_name: badName } },
      }])[0].json;
      assert.ok(o.extracted['발신자명'].includes('Emily Carter'), `F05 "${badName}" → "${o.extracted['발신자명']}"`);
    }

    // 3) F08 시나리오: m.from.name="jh.lee" + LLM이 "이 지 (jh.lee)" (본문 "베이지" 부분 문자열 충돌!) 등 환각 출력 → "(확인 필요: jh.lee)" 차단
    const f08Base = prep('F08');
    const f08HallucOut = runNode('06_judge.js', [{
      json: { ...f08Base, analysis: { ...fixtureById.F08.analysis, sender_name: '이 지 (jh.lee)' } },
    }])[0].json;
    assert.strictEqual(f08HallucOut.extracted['발신자명'], '(확인 필요: jh.lee)', `F08 환각 차단 실패: ${f08HallucOut.extracted['발신자명']}`);
    assert.strictEqual(f08HallucOut.judgement.signal, '노랑');
    assert.ok(f08HallucOut.judgement.missing.includes('발신자명'), 'F08 발신자명 누락 판정 필요');
    assert.ok(f08HallucOut.judgement.checks.some((c) => c.includes('jh.lee') && c.includes('차단')), 'F08 차단 checks 기록 누락');

    for (const halluc of ['이지 (jh.lee)', '이지', '이 지', 'JH Lee (jh.lee)', 'jh.lee', '(누락)']) {
      const o = runNode('06_judge.js', [{
        json: { ...f08Base, analysis: { ...fixtureById.F08.analysis, sender_name: halluc } },
      }])[0].json;
      assert.strictEqual(o.extracted['발신자명'], '(확인 필요: jh.lee)', `F08 "${halluc}" 차단 실패: ${o.extracted['발신자명']}`);
    }

    // 반대로 아이디 헤더여도 본문에 실제 사람 이름이 명시되어 있으면 차단하지 않음
    const f08RealBody = { ...f08Base, body: `${f08Base.body}\n안녕하세요, 이지현입니다.` };
    const f08RealOut = runNode('06_judge.js', [{
      json: { ...f08RealBody, analysis: { ...fixtureById.F08.analysis, sender_name: '이지현' } },
    }])[0].json;
    assert.strictEqual(f08RealOut.extracted['발신자명'], '이지현', '본문에 실제 이름이 있는 경우 오차단됨');

    // 4) 역회귀 시나리오: F03, F06, F09, F15 (원본 및 부서명 헤더 변형 포함)
    const f03Out = runNode('06_judge.js', [{ json: { ...prep('F03'), analysis: fixtureById.F03.analysis } }])[0].json;
    assert.strictEqual(f03Out.extracted['발신자명'], '왕리 (王丽)', `F03 역회귀: ${f03Out.extracted['발신자명']}`);
    const f03TokenOut = runNode('06_judge.js', [{
      json: { ...prep('F03'), analysis: { ...fixtureById.F03.analysis, sender_name: '王丽' } },
    }])[0].json;
    assert.strictEqual(f03TokenOut.extracted['발신자명'], '王丽');

    const f06Out = runNode('06_judge.js', [{ json: { ...prep('F06'), analysis: fixtureById.F06.analysis } }])[0].json;
    assert.strictEqual(f06Out.extracted['발신자명'], '루시아 페르난데스 (Lucía Fernández)', `F06 역회귀: ${f06Out.extracted['발신자명']}`);

    const f09Out = runNode('06_judge.js', [{ json: { ...prep('F09'), analysis: fixtureById.F09.analysis } }])[0].json;
    assert.strictEqual(f09Out.extracted['발신자명'], '베이프리 디자인기획팀 (담당자명 미기재)', `F09 역회귀: ${f09Out.extracted['발신자명']}`);
    // 헤더 자체가 부서명이어도 부서명 (담당자명 미기재) 유지
    const f09DeptHdr = {
      ...prep('F09'),
      from: { ...byId.F09.from, name: '베이프리 디자인기획팀', raw: '베이프리 디자인기획팀 <dokyung@bayfree.example>' },
      analysis: fixtureById.F09.analysis,
    };
    const f09DeptHdrOut = runNode('06_judge.js', [{ json: f09DeptHdr }])[0].json;
    assert.strictEqual(f09DeptHdrOut.extracted['발신자명'], '베이프리 디자인기획팀 (담당자명 미기재)', 'F09 부서 헤더 역회귀');

    const f15Out = runNode('06_judge.js', [{ json: { ...prep('F15'), analysis: fixtureById.F15.analysis } }])[0].json;
    assert.strictEqual(f15Out.extracted['발신자명'], '봄빛코스메틱 상품개발팀 (담당자명 미기재)', `F15 역회귀: ${f15Out.extracted['발신자명']}`);
    const f15DeptHdr = {
      ...prep('F15'),
      from: { ...byId.F15.from, name: '봄빛코스메틱 상품개발팀', raw: '봄빛코스메틱 상품개발팀 <brand.dev@bombit-cos.example>' },
      analysis: fixtureById.F15.analysis,
    };
    const f15DeptHdrOut = runNode('06_judge.js', [{ json: f15DeptHdr }])[0].json;
    assert.strictEqual(f15DeptHdrOut.extracted['발신자명'], '봄빛코스메틱 상품개발팀 (담당자명 미기재)', 'F15 부서 헤더 역회귀');

    // 5) app/server/report.js compareAll 실제 함수로 정답표 일치 판정 검증
    // exceljs 미설치 환경에서도 report.js의 실제 compareAll·compareValue 로직을 그대로 실행하도록 parseXlsx 기반 경량 어댑터만 폴백 제공
    const Module = require('module');
    const origLoad = Module._load;
    let hasExcelJs = true;
    try { require.resolve('exceljs'); } catch { hasExcelJs = false; }
    if (!hasExcelJs) {
      Module._load = function (req, ...rest) {
        if (req === 'exceljs') {
          return {
            Workbook: class {
              constructor() {
                this.xlsx = {
                  readFile: async (fp) => { this._parsed = parseXlsx(fp); },
                };
              }
              getWorksheet(name) {
                const rows = this._parsed.sheets[name] || {};
                const nums = Object.keys(rows).map(Number).sort((a, b) => a - b);
                const toRow = (n) => ({ values: [undefined, ...(rows[n] ? rows[n].cells : [])] });
                return {
                  getRow: (n) => toRow(n),
                  eachRow: (cb) => nums.forEach((n) => cb(toRow(n), n)),
                };
              }
            },
          };
        }
        return origLoad.call(this, req, ...rest);
      };
    }
    try {
      const { compareAll } = require('../server/report');
      const cmp = await compareAll([f01DeptOut, f05ShortOut, f08HallucOut, f03Out, f06Out, f09Out, f15Out]);
      const cmpById = Object.fromEntries(cmp.rows.map((r) => [r.id, r]));
      for (const id of ['F01', 'F05', 'F08', 'F03', 'F06', 'F09', 'F15']) {
        assert.ok(cmpById[id], `compareAll 결과에 ${id} 없음`);
        assert.strictEqual(cmpById[id].signalMatch, true, `${id} 신호등 불일치: got=${cmpById[id].signalGot}, exp=${cmpById[id].signalExpected}`);
        assert.strictEqual(
          cmpById[id].fields['발신자명'].result,
          '일치',
          `${id} 발신자명 compareAll 불일치: got=${JSON.stringify(cmpById[id].fields['발신자명'].got)}, exp=${JSON.stringify(cmpById[id].fields['발신자명'].expected)}`
        );
      }
      // F03 토큰 복원형("王丽")도 compareAll 일치 확인
      const cmpF03Tok = await compareAll([f03TokenOut]);
      assert.strictEqual(cmpF03Tok.rows[0].fields['발신자명'].result, '일치', 'F03 원문 표기("王丽") compareAll 불일치');
    } finally {
      Module._load = origLoad;
    }
  });

  // ── 12. 기존 고객 프로젝트 코드(projectCode) 연동 · 3열 무중단 호환 · 화면/알림/xlsx 표시 일관성 ──
  await test('기존 고객 projectCode 연동(F04·F13·F11 시드 · 직접 열 우선 · 미등록 fallback) + 3열 호환 + mail.html/08_notify/report.js 검증', async () => {
    // 1) workflow.json 3열(company, domain, note) 운영 무중단 호환 검증
    const createCustNode = wf.nodes.find((n) => n.name === '고객 테이블 준비');
    const upsertSeedNode = wf.nodes.find((n) => n.name === '시드 반영');
    assert.ok(createCustNode && upsertSeedNode, '고객 테이블 준비 / 시드 반영 노드 누락');
    assert.deepStrictEqual(
      createCustNode.parameters.columns.column.map((c) => c.name),
      ['company', 'domain', 'note'],
      '운영 3열 테이블 호환 깨짐: create 컬럼은 company/domain/note 3열 유지 필요'
    );
    assert.deepStrictEqual(
      Object.keys(upsertSeedNode.parameters.columns.value).sort(),
      ['company', 'domain', 'note'],
      '운영 3열 테이블 호환 깨짐: upsert 컬럼은 company/domain/note 3열 유지 필요'
    );

    // 2) F04·F13(가나다인터내셔널), F11(데일리포레), F01(신규), F06(확인 필요) 실제 파이프라인(01→02→05→06→07→11→08) 검증
    const pipeIds = ['F04', 'F13', 'F11', 'F01', 'F06'];
    let items = pipeIds.map((id) => ({ json: { ...byId[id], llm: { enabled: false }, publicBase: 'https://mail.example.test' } }));
    items = runNode('01_cleanse.js', items);
    items = runNode('02_attachment_scan.js', items);
    items = runNode('05_mock_analyze.js', items);
    items = runNode('06_judge.js', items);
    const drafted = runNode('07_drafts.js', items);

    // 커스텀 케이스 3종 추가:
    //  - DIRECT_ONLY: n8n 테이블에 직접 projectCode 열이 있는 행
    //  - DIRECT_WINS: projectCode 열과 note의 [PRJ-...]가 둘 다 있을 때 projectCode 열 우선
    //  - NO_CODE: projectCode 열도 note의 [PRJ-...]도 없는 기존 고객 행
    const customRows = [
      ...seedCustomers,
      { company: '커스텀직접열', domain: 'custom-direct.example', note: '운영자가 직접 입력', projectCode: 'PRJ-CUSTOM-01' },
      { company: '커스텀우선순위', domain: 'custom-prio.example', note: '[PRJ-OLD-999] 이전 메모', projectCode: 'PRJ-CUSTOM-02' },
      { company: '코드없는기존사', domain: 'nocode-old.example', note: '작년 상담 이력만 있음' },
    ].map((json) => ({ json }));

    const makeSyntheticDrafted = (id, company, email) => ({
      json: {
        ...drafted[0].json,
        id,
        from: { name: '담당자', email, raw: `담당자 <${email}>` },
        extracted: { ...drafted[0].json.extracted, '고객사명': company },
      },
    });
    const allDrafted = [
      ...drafted,
      makeSyntheticDrafted('SYN_DIRECT', '커스텀직접열', 'a@custom-direct.example'),
      makeSyntheticDrafted('SYN_PRIO', '커스텀우선순위', 'b@custom-prio.example'),
      makeSyntheticDrafted('SYN_NOCODE', '코드없는기존사', 'c@nocode-old.example'),
    ];

    const custOut = runNode('11_customer.js', [], {
      '초안 생성': allDrafted,
      '고객 목록 조회': customRows,
      '문의 이력 조회': [],
    });
    const byResId = Object.fromEntries(custOut.map((x) => [x.json.id, x.json]));

    assert.strictEqual(byResId.F04.customer.status, '기존 고객');
    assert.strictEqual(byResId.F04.customer.projectCode, 'PRJ-2026-014');
    assert.strictEqual(byResId.F13.customer.status, '기존 고객');
    assert.strictEqual(byResId.F13.customer.projectCode, 'PRJ-2026-014');
    assert.strictEqual(byResId.F11.customer.status, '기존 고객');
    assert.strictEqual(byResId.F11.customer.projectCode, 'PRJ-2025-089');

    assert.strictEqual(byResId.SYN_DIRECT.customer.status, '기존 고객');
    assert.strictEqual(byResId.SYN_DIRECT.customer.projectCode, 'PRJ-CUSTOM-01');
    assert.strictEqual(byResId.SYN_PRIO.customer.status, '기존 고객');
    assert.strictEqual(byResId.SYN_PRIO.customer.projectCode, 'PRJ-CUSTOM-02', '직접 projectCode 열이 note의 [PRJ-...]보다 우선해야 함');

    assert.strictEqual(byResId.SYN_NOCODE.customer.status, '기존 고객');
    assert.strictEqual('projectCode' in byResId.SYN_NOCODE.customer, false, '코드 없는 기존 고객은 projectCode 생략 필요');
    assert.strictEqual(byResId.F01.customer.status, '신규 고객 후보');
    assert.strictEqual('projectCode' in byResId.F01.customer, false);
    assert.strictEqual(byResId.F06.customer.status, '확인 필요');
    assert.strictEqual('projectCode' in byResId.F06.customer, false);

    // 3) mail.html custText 실제 함수 추출·검증
    const htmlSrc = fs.readFileSync(MAIL_HTML_PATH, 'utf8');
    const custTextSrc = htmlSrc.match(/function custText\(c\) \{[\s\S]*?\n\}/);
    assert.ok(custTextSrc, 'mail.html custText 추출 실패');
    const custText = new Function(`${custTextSrc[0]}; return custText;`)();
    assert.strictEqual(custText(byResId.F04.customer), '기존 고객 (PRJ-2026-014)');
    assert.strictEqual(custText(byResId.F13.customer), '기존 고객 (PRJ-2026-014)');
    assert.strictEqual(custText(byResId.F11.customer), '기존 고객 (PRJ-2025-089)');
    assert.strictEqual(custText(byResId.SYN_DIRECT.customer), '기존 고객 (PRJ-CUSTOM-01)');
    assert.strictEqual(custText(byResId.SYN_NOCODE.customer), '기존 고객 (프로젝트 코드 미등록)');
    assert.strictEqual(custText(byResId.F01.customer), '신규 고객');
    assert.strictEqual(custText(byResId.F06.customer), '확인 필요');

    // 4) 08_notify.js 알림 HTML (notification + salesAlert) 프로젝트 코드 배지 검증
    const notified = runNode('08_notify.js', custOut);
    const notifById = Object.fromEntries(notified.map((x) => [x.json.id, x.json]));
    for (const [id, expectedBadge] of [
      ['F04', '👤 기존 고객 (PRJ-2026-014)</span>'],
      ['F13', '👤 기존 고객 (PRJ-2026-014)</span>'],
      ['F11', '👤 기존 고객 (PRJ-2025-089)</span>'],
      ['SYN_DIRECT', '👤 기존 고객 (PRJ-CUSTOM-01)</span>'],
      ['SYN_NOCODE', '👤 기존 고객</span>'],
      ['F01', '👤 신규 고객 후보</span>'],
    ]) {
      assert.ok(notifById[id].notification.html.includes(expectedBadge), `${id} notification.html 배지 불일치: ${expectedBadge}`);
      assert.ok(notifById[id].salesAlert.html.includes(expectedBadge), `${id} salesAlert.html 배지 불일치: ${expectedBadge}`);
    }

    // 5) report.js buildWorkbook xlsx '결과' 시트 '고객 구분' 열 검증 (exceljs 미설치 환경 호환)
    const Module = require('module');
    const origLoad = Module._load;
    let hasExcelJs = true;
    try { require.resolve('exceljs'); } catch { hasExcelJs = false; }
    if (!hasExcelJs) {
      Module._load = function (req, ...rest) {
        if (req === 'exceljs') {
          const makeRow = (values, keyIndex) => {
            const cells = new Map();
            const getCell = (k) => {
              const idx = typeof k === 'number' ? k : (keyIndex.get(k) || 0);
              if (!cells.has(idx)) cells.set(idx, { value: values[idx] });
              return cells.get(idx);
            };
            return {
              values,
              getCell,
              eachCell: (cb) => { for (let i = 1; i < values.length; i++) cb(getCell(i), i); },
            };
          };
          const makeSheet = () => {
            const rows = [];
            let keyIndex = new Map();
            return {
              _cols: [],
              get columnCount() { return this._cols.length || (rows[0] ? rows[0].values.length - 1 : 0); },
              set columns(cols) {
                this._cols = cols;
                keyIndex = new Map(cols.map((c, i) => [c.key, i + 1]));
                rows[0] = makeRow([undefined, ...cols.map((c) => c.header)], keyIndex);
              },
              addRow(data) {
                const vals = Array.isArray(data)
                  ? [undefined, ...data]
                  : [undefined, ...this._cols.map((c) => data[c.key])];
                const r = makeRow(vals, keyIndex);
                rows.push(r);
                return r;
              },
              getRow: (n) => rows[n - 1] || makeRow([undefined], keyIndex),
              getCell: () => ({}),
              getColumn: () => ({}),
              eachRow: (cb) => rows.forEach((r, i) => cb(r, i + 1)),
            };
          };
          return {
            Workbook: class {
              constructor() {
                this._sheets = new Map();
                this.xlsx = {
                  readFile: async (fp) => { this._parsed = parseXlsx(fp); },
                };
              }
              addWorksheet(name) {
                const ws = makeSheet();
                this._sheets.set(name, ws);
                return ws;
              }
              getWorksheet(name) {
                if (this._sheets.has(name)) return this._sheets.get(name);
                const rows = (this._parsed && this._parsed.sheets[name]) || {};
                const nums = Object.keys(rows).map(Number).sort((a, b) => a - b);
                const toRow = (n) => ({ values: [undefined, ...(rows[n] ? rows[n].cells : [])] });
                return { getRow: (n) => toRow(n), eachRow: (cb) => nums.forEach((n) => cb(toRow(n), n)) };
              }
            },
          };
        }
        return origLoad.call(this, req, ...rest);
      };
    }
    try {
      const { buildWorkbook } = require('../server/report');
      const { wb } = await buildWorkbook({ run: {}, results: notified.map((x) => x.json) });
      const resSheet = wb.getWorksheet('결과');
      const headers = resSheet.getRow(1).values;
      const idCol = headers.indexOf('ID');
      const custCol = headers.indexOf('고객 구분');
      assert.ok(idCol > 0 && custCol > 0, 'xlsx 결과 시트 ID/고객 구분 열 누락');
      const custCellById = {};
      resSheet.eachRow((row, n) => {
        if (n > 1) custCellById[row.getCell(idCol).value] = row.getCell(custCol).value;
      });
      assert.strictEqual(custCellById.F04, '기존 고객 (PRJ-2026-014)');
      assert.strictEqual(custCellById.F13, '기존 고객 (PRJ-2026-014)');
      assert.strictEqual(custCellById.F11, '기존 고객 (PRJ-2025-089)');
      assert.strictEqual(custCellById.SYN_DIRECT, '기존 고객 (PRJ-CUSTOM-01)');
      assert.strictEqual(custCellById.SYN_NOCODE, '기존 고객');
      assert.strictEqual(custCellById.F01, '신규 고객 후보');
      assert.strictEqual(custCellById.F06, '확인 필요');
    } finally {
      Module._load = origLoad;
    }
  });

  // ── 13. 신호등 ↔ 행동 1:1 불변식 · 일반 규칙 · 임의 합성 메일 검증 ──
  await test('신호등↔행동 1:1 불변식(20건 전수 20/20 + 합성 메일: 용기 선검토·초록 상대기한·다국어 영문 초안)', async () => {
    // 1) 20건 데이터셋 전체 파이프라인(01→02→03→05→06→07→11→08)
    let items = mails.map((m) => ({ json: { ...m, llm: { enabled: false } } }));
    items = runNode('01_cleanse.js', items).filter((x) => x.json.cleanse.status === '통과');
    items = runNode('02_attachment_scan.js', items);
    items = runNode('03_build_ai_request.js', seedCustomers.map((json) => ({ json })), { '첨부 스캔': items });
    items = runNode('05_mock_analyze.js', items);
    items = runNode('06_judge.js', items);
    items = runNode('07_drafts.js', items);
    items = runNode('11_customer.js', [], { '초안 생성': items, '고객 목록 조회': seedCustomers.map((json) => ({ json })), '문의 이력 조회': [] });
    items = runNode('08_notify.js', items);

    const byRes = Object.fromEntries(items.map((x) => [x.json.id, x.json]));
    const dist = { 초록: 0, 노랑: 0, 빨강: 0 };
    for (const { json: m } of items) {
      dist[m.judgement.signal]++;
      if (m.judgement.signal === '초록') {
        assert.strictEqual(m.draft.kind, '담당자 전달 요약', `${m.id} 초록인데 담당자 전달 요약 아님: ${m.draft.kind}`);
        assert.strictEqual(m.review.type, '전달 승인', `${m.id} 초록인데 review.type이 전달 승인 아님: ${m.review.type}`);
        assert.strictEqual(m.dateDraft, null, `${m.id} 초록 메일 dateDraft는 null`);
        assert.notStrictEqual(m.notification.to[0].id, 'S01', `${m.id} 초록 메일은 제형/용기 담당자에게 라우팅`);
      } else if (m.judgement.signal === '노랑') {
        assert.strictEqual(m.draft.kind, '고객사 정보 확인 요청', `${m.id} 노랑인데 고객사 정보 확인 요청 아님: ${m.draft.kind}`);
        assert.strictEqual(m.review.type, '고객 회신', `${m.id} 노랑인데 review.type이 고객 회신 아님: ${m.review.type}`);
        assert.strictEqual(m.draft.to, m.from.email, `${m.id} 노랑 회신 대상 불일치`);
      } else if (m.judgement.signal === '빨강') {
        assert.strictEqual(m.draft.kind, '고객사 첨부 재전송 요청', `${m.id} 빨강인데 고객사 첨부 재전송 요청 아님: ${m.draft.kind}`);
        assert.strictEqual(m.review.type, '고객 회신', `${m.id} 빨강인데 review.type이 고객 회신 아님: ${m.review.type}`);
        assert.strictEqual(m.draft.to, m.from.email, `${m.id} 빨강 회신 대상 불일치`);
      }
    }
    assert.deepStrictEqual(dist, { 초록: 11, 노랑: 6, 빨강: 3 }, `신호등 분포 불일치: ${JSON.stringify(dist)}`);

    // F02·F04·F09·F18 모두 초록 + 담당자 전달 승인 + 올바른 담당자 라우팅
    for (const [id, staffName] of [['F02', '이수민'], ['F04', '한서진'], ['F09', '한서진'], ['F18', '한서진']]) {
      assert.strictEqual(byRes[id].judgement.signal, '초록', `${id} 초록이어야 함`);
      assert.strictEqual(byRes[id].draft.kind, '담당자 전달 요약', `${id} 담당자 전달 요약이어야 함`);
      assert.strictEqual(byRes[id].review.type, '전달 승인', `${id} 전달 승인이이어야 함`);
      assert.strictEqual(byRes[id].notification.to[0].name, staffName, `${id} 담당자 라우팅 불일치`);
    }
    assert.ok(byRes.F18.judgement.reasons.some((r) => r.includes('용기 선검토 대상')));

    // F06 (스페인어, 노랑) 영문 초안 정상 생성 (mock 및 LLM 음역 발신자명 모두 원문 성함 사용)
    assert.strictEqual(byRes.F06.language.needsTranslation, true);
    assert.ok(byRes.F06.draft.bodyCustomer.includes('Dear Lucía Fernández,'), `F06 mock 영문 인사말: ${byRes.F06.draft.bodyCustomer}`);
    assert.ok(byRes.F06.draft.bodyCustomer.includes('Your company / brand name'));
    const f06Llm = runNode('07_drafts.js', runNode('06_judge.js', [{ json: { ...byId.F06, receivedAt: '2026-11-12 09:05', attachmentScan: { results: [], hasBlocking: false, mentionedButMissing: false }, analysis: fixtureById.F06.analysis } }]))[0].json;
    assert.ok(f06Llm.draft.bodyCustomer.startsWith('Dear Lucía Fernández,'), `F06 LLM 영문 인사말에 한글 음역이 남으면 안 됨: ${f06Llm.draft.bodyCustomer.split('\n')[0]}`);

    // 정답표와 20건 신호등 일치율 20/20 검증
    const { sheets } = parseXlsx(ANSWER_KEY_PATH);
    const ans = sheets['정답'];
    const headers = ans[1].cells.map((h) => String(h || '').trim());
    const sigIdx = headers.indexOf('예상 신호등');
    let matchCnt = 0;
    for (let r = 2; r <= 21; r++) {
      const id = (ans[r].cells[0] || '').trim();
      const exp = (ans[r].cells[sigIdx] || '').trim();
      assert.strictEqual(byRes[id].judgement.signal, exp, `정답표 불일치(${id}): got=${byRes[id].judgement.signal}, exp=${exp}`);
      matchCnt++;
    }
    assert.strictEqual(matchCnt, 20);

    // 2) 완전히 새로운 임의 합성 메일(비 F-ID) 일반화 규칙 검증
    const makeSyn = (id, overrides, analysis) => ({
      json: {
        id,
        receivedAt: '2026-12-10 11:00',
        originalTz: 'UTC+09:00',
        dateRaw: '2026-12-10 (목) 11:00',
        subject: '문의',
        from: { name: '김고객', email: 'client@syn-brand.example', raw: '김고객 <client@syn-brand.example>' },
        to: { email: 'jihoon.kim@kolmar-test.example', raw: 'jihoon.kim@kolmar-test.example' },
        declaredAttachments: [],
        attachments: [],
        attachmentScan: { results: [], hasBlocking: false, declaredButMissing: false, mentionedButMissing: false, summary: '첨부 없음' },
        body: '',
        analysisMeta: { engine: 'OpenAI', model: 'gpt-5.4-mini', error: '' },
        ...overrides,
        analysis: {
          language: 'ko', inquiry_type: '용기 소싱', sender_name: '김고객', company: '신규코스메틱',
          product_category: '스킨케어 / 크림', product_name: '', texture: '', color: '', efficacy: '', concept: '',
          certification: '', other: '', due_date: { type: '명시', original: '2027-02-10', normalized: '2027-02-10' },
          urgent_expressions: [], attachment_mentioned: false, attachment_findings: '', conflicts: [],
          product_candidates: [], summary: ['용기 소싱 · 신규코스메틱 · 용기', '50mL 에어리스 용기', '희망일 2027-02-10'],
          translation_ko: { subject: '', segments: [] },
          ...analysis,
        },
      },
    });

    const synItems = [
      // (A) 한국어 용기 소싱 + 내용물 미정 명시 → 초록 + 한서진 전달 승인
      makeSyn('SYN_CONT_UNDEC_KO', {
        subject: '신규 라인 에어리스 용기 소싱 문의',
        body: '안녕하세요, 신규코스메틱 김고객입니다. 내용물은 아직 정해지지 않아 용기 먼저 알아봐 주세요. 50mL 에어리스 용기, 2027-02-10 입고 희망합니다.',
      }, { product_category: '(누락)' }),
      // (B) 영어 용기 소싱 + 내용물 미정 명시 → 초록 + 한서진 전달 승인
      makeSyn('SYN_CONT_UNDEC_EN', {
        subject: 'Airless bottle packaging sourcing inquiry',
        from: { name: 'Alex Morgan', email: 'alex@lumina.example', raw: 'Alex Morgan <alex@lumina.example>' },
        body: 'Hello, I am Alex Morgan at Lumina Beauty. We need packaging sourcing for a 50mL matte white airless bottle. The formula contents are not yet decided, so please source the packaging first. Target date: 2027-02-10.',
      }, { language: 'en', sender_name: '알렉스 모건 (Alex Morgan)', company: '루미나 뷰티 (Lumina Beauty)', product_category: '(누락: 내용물 미정)' }),
      // (C) 제형 개발 + 내용물 미정 명시 → 용기 소싱이 아니므로 노랑 + 고객 정보 확인 회신 (제품 품목 질문 필수)
      makeSyn('SYN_FORM_UNDEC', {
        subject: '신규 제형 개발 문의',
        body: '안녕하세요, 신규코스메틱 김고객입니다. 내용물은 아직 미정인데 제형 개발 의뢰드립니다. 2027-02-10까지 샘플 원합니다.',
      }, { inquiry_type: '제형 개발', product_category: '(누락: 내용물 미정)' }),
      // (D) 용기 소싱 + 내용물 미정 명시 + 고객사명 누락 → 노랑, 회사명만 질문(제품 품목은 묻지 않음)
      makeSyn('SYN_CONT_UNDEC_NO_CO', {
        subject: '용기 소싱 문의',
        body: '안녕하세요, 김고객입니다. 내용물은 아직 확정 전이라 용기 먼저 문의드립니다. 2027-02-10 희망합니다.',
      }, { company: '(누락)', product_category: '(누락: 내용물 미정)' }),
      // (E) 초록 + 상대 기한 + 혼합 문의 → 초록 + 담당자 전달 요약(이수민 to, 한서진 cc)
      makeSyn('SYN_GREEN_MIXED_REL', {
        subject: '크림 제형 및 용기 일괄 의뢰',
        body: '안녕하세요, 신규코스메틱 김고객입니다. 수분 크림 제형 개발과 50mL 단지 용기 소싱을 함께 요청드립니다. 1월 중순쯤 샘플 받고 싶습니다.',
      }, { inquiry_type: '제형 개발 + 용기 소싱', product_category: '스킨케어 / 크림', due_date: { type: '상대', original: '1월 중순', normalized: '2027-01-15' } }),
      // (F) 초록 + 날짜 없음 → 초록 + 담당자 전달 요약 (고객 회신으로 빠지지 않음)
      makeSyn('SYN_GREEN_NODATE', {
        subject: '선크림 제형 개발 의뢰',
        body: '안녕하세요, 신규코스메틱 김고객입니다. SPF50+ 선크림 제형 개발 문의드립니다.',
      }, { inquiry_type: '제형 개발', product_category: '선케어 / 선크림', due_date: { type: '없음', original: '', normalized: '' } }),
      // (G) 외국어(프랑스어) 누락 메일 → 노랑 + 고객 회신 + 영문 bodyCustomer 생성
      makeSyn('SYN_FR_YELLOW', {
        subject: 'Demande de développement de sérum',
        from: { name: 'Claire Dupont', email: 'claire@atelier-paris.example', raw: 'Claire Dupont <claire@atelier-paris.example>' },
        body: 'Bonjour, nous souhaitons développer un sérum hydratant pour notre nouvelle gamme. Merci de nous répondre avant le 2027-02-10. Cordialement, Claire Dupont',
      }, { language: 'fr', inquiry_type: '제형 개발', sender_name: '클레르 뒤퐁 (Claire Dupont)', company: '(누락)', product_category: '스킨케어 / 세럼' }),
      // (H) 외국어(일본어) 빨강(첨부 손상) 메일 → 빨강 + 고객 회신 + 영문 bodyCustomer 생성
      makeSyn('SYN_JA_RED', {
        subject: '化粧水容器のソーシングについて',
        from: { name: '佐藤花子', email: 'sato@sakura-cosme.example', raw: '佐藤花子 <sato@sakura-cosme.example>' },
        body: 'こんにちは。さくらコスメの佐藤花子です。化粧水ボトルの仕様書を添付します。ご確認お願いいたします。',
        declaredAttachments: ['spec.xlsx'],
        attachments: [{ name: 'spec.xlsx', storedFile: 'spec.xlsx', size: 120, ext: 'xlsx' }],
        attachmentScan: { results: [{ name: 'spec.xlsx', status: '손상', issue: '파일 손상', detail: 'ZIP 손상' }], hasBlocking: true, declaredButMissing: false, mentionedButMissing: false, summary: 'spec.xlsx: 손상' },
      }, { language: 'ja', inquiry_type: '용기 소싱', sender_name: '사토 하나코 (佐藤花子)', company: '사쿠라코스메 (さくらコスメ)', product_category: '스킨케어 / 토너', due_date: { type: '없음', original: '', normalized: '' } }),
    ];

    const synOut = runNode('08_notify.js', runNode('07_drafts.js', runNode('06_judge.js', synItems)));
    const synById = Object.fromEntries(synOut.map((x) => [x.json.id, x.json]));

    // 모든 합성 메일 신호등 ↔ 행동 1:1 불변식 검증
    for (const { json: m } of synOut) {
      if (m.judgement.signal === '초록') {
        assert.strictEqual(m.draft.kind, '담당자 전달 요약', `${m.id} 초록 불변식 위반`);
        assert.strictEqual(m.review.type, '전달 승인', `${m.id} 초록 review 불변식 위반`);
      } else if (m.judgement.signal === '노랑') {
        assert.strictEqual(m.draft.kind, '고객사 정보 확인 요청', `${m.id} 노랑 불변식 위반`);
        assert.strictEqual(m.review.type, '고객 회신', `${m.id} 노랑 review 불변식 위반`);
      } else {
        assert.strictEqual(m.draft.kind, '고객사 첨부 재전송 요청', `${m.id} 빨강 불변식 위반`);
        assert.strictEqual(m.review.type, '고객 회신', `${m.id} 빨강 review 불변식 위반`);
      }
    }

    assert.strictEqual(synById.SYN_CONT_UNDEC_KO.judgement.signal, '초록');
    assert.ok(synById.SYN_CONT_UNDEC_KO.judgement.reasons.some((r) => r.includes('용기 선검토 대상')));
    assert.strictEqual(synById.SYN_CONT_UNDEC_KO.notification.to[0].name, '한서진');

    assert.strictEqual(synById.SYN_CONT_UNDEC_EN.judgement.signal, '초록');
    assert.strictEqual(synById.SYN_CONT_UNDEC_EN.notification.to[0].name, '한서진');

    assert.strictEqual(synById.SYN_FORM_UNDEC.judgement.signal, '노랑');
    assert.ok(synById.SYN_FORM_UNDEC.draft.bodyKo.includes('제품 품목'), '제형 개발+내용물 미정은 제품 품목을 물어야 함');

    assert.strictEqual(synById.SYN_CONT_UNDEC_NO_CO.judgement.signal, '노랑');
    assert.deepStrictEqual(synById.SYN_CONT_UNDEC_NO_CO.judgement.missing, ['고객사명']);
    assert.ok(synById.SYN_CONT_UNDEC_NO_CO.draft.bodyKo.includes('회사(브랜드)명'));
    assert.strictEqual(synById.SYN_CONT_UNDEC_NO_CO.draft.bodyKo.includes('제품 품목'), false);

    assert.strictEqual(synById.SYN_GREEN_MIXED_REL.judgement.signal, '초록');
    assert.strictEqual(synById.SYN_GREEN_MIXED_REL.notification.to[0].name, '이수민');
    assert.strictEqual(synById.SYN_GREEN_MIXED_REL.notification.cc[0].name, '한서진');

    assert.strictEqual(synById.SYN_GREEN_NODATE.judgement.signal, '초록');
    assert.strictEqual(synById.SYN_GREEN_NODATE.notification.to[0].name, '이수민');

    assert.strictEqual(synById.SYN_FR_YELLOW.language.needsTranslation, true);
    assert.strictEqual(synById.SYN_FR_YELLOW.judgement.signal, '노랑');
    assert.ok(synById.SYN_FR_YELLOW.draft.bodyCustomer.startsWith('Dear Claire Dupont,'));
    assert.ok(synById.SYN_FR_YELLOW.draft.bodyCustomer.includes('Your company / brand name'));

    assert.strictEqual(synById.SYN_JA_RED.language.needsTranslation, true);
    assert.strictEqual(synById.SYN_JA_RED.judgement.signal, '빨강');
    assert.ok(synById.SYN_JA_RED.draft.bodyCustomer.startsWith('Dear 佐藤花子,'));
    assert.ok(synById.SYN_JA_RED.draft.bodyCustomer.includes('spec.xlsx'));
  });

  // ── 14. mail.html UX 5건 실코드 추출·실행 검증 ──
  await test('mail.html UX 5건: 받은편지함 총 건수 배지 · 외국어 기본 영문 · 보낸편지함 성함+이메일 · 받은편지함 완료 태그 · 문구 정리', () => {
    const htmlSrc = fs.readFileSync(MAIL_HTML_PATH, 'utf8');
    const extractFn = (re, name) => {
      const m = htmlSrc.match(re);
      assert.ok(m, `mail.html ${name} 추출 실패`);
      return m[0];
    };
    const defaultLangSrc = extractFn(/function defaultDraftLang\([\s\S]*?\n\}/, 'defaultDraftLang');
    const activeLangSrc = extractFn(/function activeDraftLang\([\s\S]*?\n\}/, 'activeDraftLang');
    const parseRecSrc = extractFn(/function parseRecipient\([\s\S]*?\n\}/, 'parseRecipient');
    const sentRecSrc = extractFn(/function sentRecipientHtml\([\s\S]*?\n\}/, 'sentRecipientHtml');
    const rvTagSrc = extractFn(/function rvTag\(r\) \{[\s\S]*?\n\}/, 'rvTag');
    const rowMailSrc = extractFn(/function rowMail\(r, f\) \{[\s\S]*?\n\}/, 'rowMail');
    const composeCardSrc = extractFn(/function composeCard\([\s\S]*?\n\}/, 'composeCard');
    const replyBoxSrc = extractFn(/function replyBox\(r, t = 'main'\) \{[\s\S]*?\n\}/, 'replyBox');
    const sentReplySrc = extractFn(/function sentReplyBox\(r, t = 'main'\) \{[\s\S]*?\n\}/, 'sentReplyBox');
    const renderNavSrc = extractFn(/function renderNav\(\) \{[\s\S]*?\n\}/, 'renderNav');

    // (1) 받은편지함 옆 총 건수 배지: 모든 메일을 읽어도 총 건수 표시, 0건이면 미표시
    assert.ok(renderNavSrc.includes('<span class="cnt">${f.items.length || \'\'}</span>'), 'renderNav 받은편지함 총 건수 배지 누락');
    assert.strictEqual(renderNavSrc.includes('unreadCount'), false, 'renderNav에 unreadCount 분기가 남아 있음');

    const sandbox = new Function(`
      const ui = { me: 'S01', folder: 'inbox', sel: null, draftLang: null, draftLangId: null, read: new Set(['F01', 'F02']), edits: {} };
      const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const kstToday = () => '2026-12-10';
      const todayDday = () => null;
      const shortTime = (t) => t || '';
      const gmailFrom = (r) => (r.from && (r.from.name || (r.from.email || '').split('@')[0])) || '(보낸 사람 없음)';
      const addrOf = (r) => (r.from ? (r.from.name ? r.from.name + ' <' + r.from.email + '>' : r.from.email) : '');
      const rv = (r) => r.review || { type: '고객 회신', status: '초안' };
      const dateRv = (r) => (r.review && r.review.dateReply) || null;
      const pendingReply = (r) => rv(r).type === '고객 회신' && ['승인 대기', '초안'].includes(rv(r).status) && r.draft && r.draft.to;
      const pendingDate = () => false;
      const dateSent = () => false;
      const isSent = (r) => ['전달 완료', '발송 완료'].includes(rv(r).status) || dateSent(r);
      const sentAtOf = (r) => r.composed ? r.sentAt : rv(r).type === '전달 승인' ? (r.notification && r.notification.sentAt) : rv(r).sentAt;
      const svgI = () => '<svg/>';
      const starBtn = () => '<button/>';
      const sx = (t) => (t === 'date' ? 'D' : '');
      const chip = (t) => '<span class="chip">' + esc(t) + '</span>';
      const REPLY_IC = () => '';
      const SEND_IC = '';
      const newMailBtn = () => '';
      ${defaultLangSrc}
      ${activeLangSrc}
      ${parseRecSrc}
      ${sentRecSrc}
      ${rvTagSrc}
      ${rowMailSrc}
      ${composeCardSrc}
      ${sentReplySrc}
      ${replyBoxSrc}
      return { ui, defaultDraftLang, activeDraftLang, parseRecipient, sentRecipientHtml, rvTag, rowMail, replyBox };
    `)();

    // (2) 외국어 메일 기본 발송 언어 'en' 자동 선택 (F06 스페인어 + 합성 영어/프랑스어/중국어/일본어 + 한국어 전환)
    const makeForeignMail = (id, code, name) => ({
      id,
      language: { code, name, needsTranslation: true },
      review: { type: '고객 회신', status: '승인 대기' },
      draft: { to: 'buyer@global.example', subject: '추가 정보 확인 요청 관련 회신드립니다', bodyKo: '한국어 초안 본문', bodyCustomer: 'English reply body for ' + id },
    });
    const koMail = {
      id: 'SYN_KO',
      language: { code: 'ko', name: '한국어', needsTranslation: false },
      review: { type: '고객 회신', status: '승인 대기' },
      draft: { to: 'kim@local.example', subject: '추가 정보 확인 요청 관련 회신드립니다', bodyKo: '한국어 초안 본문', bodyCustomer: '' },
    };
    for (const [id, code, name] of [['F06', 'es', '스페인어'], ['SYN_EN', 'en', '영어'], ['SYN_FR', 'fr', '프랑스어'], ['SYN_ZH', 'zh', '중국어'], ['SYN_JA', 'ja', '일본어']]) {
      const m = makeForeignMail(id, code, name);
      assert.strictEqual(sandbox.activeDraftLang(m, m.draft), 'en', `${id}(${name}) 기본 언어는 en이어야 함`);
      const html = sandbox.replyBox(m);
      assert.ok(html.includes('data-dl="en" class="on">고객 발송용 (영문)</button>'), `${id} 기본 활성 탭은 고객 발송용 (영문)`);
      assert.ok(html.includes('data-dl="ko" class="">한국어</button>'), `${id} 한국어 전환 탭 유지`);
      assert.ok(html.includes('English reply body for ' + id), `${id} 기본 본문이 영문이어야 함`);
    }
    // 한국어 탭 전환 후 → 다른 외국어 메일을 열면 다시 기본 'en' (openMail 없이 직접 전환해도 안전)
    const f06Ui = makeForeignMail('F06', 'es', '스페인어');
    const synFrUi = makeForeignMail('SYN_FR2', 'fr', '프랑스어');
    sandbox.ui.draftLang = 'ko'; sandbox.ui.draftLangId = 'F06';
    assert.strictEqual(sandbox.activeDraftLang(f06Ui, f06Ui.draft), 'ko', '수동으로 한국어 탭 선택 시 ko 유지');
    assert.strictEqual(sandbox.replyBox(f06Ui).includes('한국어 초안 본문'), true);
    assert.strictEqual(sandbox.activeDraftLang(synFrUi, synFrUi.draft), 'en', '다른 외국어 메일로 이동 시 기본 en 복귀');
    assert.strictEqual(sandbox.activeDraftLang(koMail, koMail.draft), 'ko', '한국어 메일은 기본 ko');

    // (3) 보낸편지함 받는 사람 성함(없으면 @ 앞부분) + 이메일 함께 표시 (고객 회신 / 담당자 전달 / 직접 작성)
    const sentFolder = { id: 'sent', kind: 'sent' };
    const sentCustNamed = {
      id: 'F06', from: { name: 'Lucía Fernández', email: 'lucia.fdez.beauty@gmail.com' },
      extracted: { '문의유형': '제형 개발' }, judgement: { signal: '노랑' },
      review: { type: '고객 회신', status: '발송 완료', sentAt: '2026-12-10T01:00:00Z', sent: { to: 'lucia.fdez.beauty@gmail.com', subject: '회신', body: '본문', delivered: true } },
    };
    const sentCustNoName = {
      id: 'SYN_NONAME', from: { name: '', email: 'dokyung@bayfree.example' },
      extracted: { '문의유형': '용기 소싱' }, judgement: { signal: '노랑' },
      review: { type: '고객 회신', status: '발송 완료', sentAt: '2026-12-10T01:00:00Z', sent: { to: 'dokyung@bayfree.example', subject: '회신', body: '본문', delivered: true } },
    };
    const sentStaffFwd = {
      id: 'F04', from: { name: '이하은', email: 'haeun.lee@ganada-intl.example' },
      extracted: { '문의유형': '용기 소싱' }, judgement: { signal: '초록' },
      notification: { to: [{ id: 'S03', name: '한서진', role: '용기 소싱 담당자', email: 'seojin.han@kolmar-test.example' }], subject: '전달 제목', sentAt: '2026-12-10T01:00:00Z', delivered: true },
      review: { type: '전달 승인', status: '전달 완료' },
    };
    const sentComposed = {
      id: 'M1', composed: true, sentAt: '2026-12-10T01:00:00Z', subject: '직접 발송',
      to: [{ name: '이수민', email: 'sumin.lee@kolmar-test.example' }, { name: '', email: 'buyer@brand.example' }],
    };
    const rCust1 = sandbox.rowMail(sentCustNamed, sentFolder);
    assert.ok(rCust1.includes('받는 사람: Lucía Fernández') && rCust1.includes('lucia.fdez.beauty@gmail.com'), rCust1);
    const rCust2 = sandbox.rowMail(sentCustNoName, sentFolder);
    assert.ok(rCust2.includes('받는 사람: dokyung') && rCust2.includes('dokyung@bayfree.example'), rCust2);
    const rFwd = sandbox.rowMail(sentStaffFwd, sentFolder);
    assert.ok(rFwd.includes('받는 사람: 한서진') && rFwd.includes('seojin.han@kolmar-test.example'), rFwd);
    const rComp = sandbox.rowMail(sentComposed, sentFolder);
    assert.ok(rComp.includes('받는 사람: 이수민, buyer') && rComp.includes('sumin.lee@kolmar-test.example, buyer@brand.example'), rComp);

    // (4) 받은편지함 목록·상세 헤더에 완료 상태 태그(전달 완료 / 전송 완료 / 승인 완료 · 미발송) 표시
    const inboxFolder = { id: 'inbox', kind: 'mail' };
    const inboxFwdDone = sandbox.rowMail(sentStaffFwd, inboxFolder);
    assert.ok(inboxFwdDone.includes('t-rv done">전달 완료</span>'), `받은편지함 전달 완료 태그 누락: ${inboxFwdDone}`);
    const inboxReplyDone = sandbox.rowMail(sentCustNamed, inboxFolder);
    assert.ok(inboxReplyDone.includes('t-rv done">전송 완료</span>'), `받은편지함 전송 완료 태그 누락: ${inboxReplyDone}`);
    const inboxNotSent = sandbox.rowMail({
      ...sentStaffFwd, notification: { ...sentStaffFwd.notification, delivered: false },
    }, inboxFolder);
    assert.ok(inboxNotSent.includes('t-rv draft">승인 완료 · 미발송</span>'), `받은편지함 미발송 태그 누락: ${inboxNotSent}`);
    const inboxPending = sandbox.rowMail({
      ...sentStaffFwd, review: { type: '전달 승인', status: '승인 대기' },
    }, inboxFolder);
    assert.strictEqual(inboxPending.includes('t-rv'), false, '미완료(승인 대기) 메일은 받은편지함 목록에 완료 태그를 붙이지 않음');
    assert.ok(htmlSrc.includes("ui.me === 'S01' && isSent(r) ? ` ${rvTag(r)}` : ''"), '받은편지함 상세 헤더(<h1>) 완료 상태 태그 누락');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n총 ${results.length}건 중 ${results.length - failed.length}건 통과, ${failed.length}건 실패`);
  if (failed.length) process.exit(1);
})();

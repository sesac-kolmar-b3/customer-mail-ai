// n8n 없이 Code 노드 소스를 순서대로 실행해 보는 로컬 테스트 하네스 (대체 분석 경로)
// 사용: node scripts/test-pipeline.js [--noise] [--id F05]
const fs = require('fs');
const path = require('path');
const { loadInbox } = require('../server/mailbox');
const CODE = path.join(__dirname, '..', 'n8n', 'code');

function runNode(file, items, ctx = {}) {
  const src = fs.readFileSync(path.join(CODE, file), 'utf8');
  const $input = { all: () => items };
  const $ = (name) => ({ all: () => ctx[name] || [], itemMatching: (i) => (ctx[name] || [])[i] });
  const fn = new Function('$input', '$', '$execution', `return (function(){${src}\n})();`);
  return fn($input, $, { id: 'local' });
}

(async () => {
  const noise = process.argv.includes('--noise');
  const idArg = process.argv.indexOf('--id') > -1 ? process.argv[process.argv.indexOf('--id') + 1] : null;
  const mails = await loadInbox({ noise });
  let items = mails.map((m) => ({ json: { ...m, llm: { enabled: false } } }));
  items = runNode('01_cleanse.js', items);
  const excluded = items.filter((i) => i.json.cleanse.status !== '통과');
  items = items.filter((i) => i.json.cleanse.status === '통과');
  items = runNode('02_attachment_scan.js', items);
  // 고객 목록: Data Table 대신 workflow.json의 시드 목록. AI 요청 구성은 입력=고객 목록, 메일=첨부 스캔 결과
  const wf = require('../n8n/workflow.json');
  const seedNode = wf.nodes.find((n) => n.name === '기존 고객 목록 (시드)');
  const seed = seedNode ? new Function(seedNode.parameters.jsCode)().map((x) => x.json) : [];
  items = runNode('03_build_ai_request.js', seed.map((json) => ({ json })), { '첨부 스캔': items });
  items = runNode('05_mock_analyze.js', items);
  items = runNode('06_judge.js', items);
  items = runNode('07_drafts.js', items);
  // 고객 구분: 같은 시드 목록과 빈 이력으로 실행
  items = runNode('11_customer.js', [], { '초안 생성': items, '고객 목록 조회': seed.map((json) => ({ json })), '문의 이력 조회': [] });
  items = runNode('08_notify.js', items);
  const done = runNode('10_complete.js', [], { '담당자 알림 생성': items });

  for (const x of excluded) console.log(`${x.json.id}  [제외: ${x.json.cleanse.status}] ${x.json.cleanse.reason}`);
  for (const { json: m } of items) {
    if (idArg && m.id !== idArg) continue;
    const sysErrs = (m.attachmentScan && m.attachmentScan.systemErrors) || [];
    const sysTag = sysErrs.length ? ` | [시스템 점검: ${sysErrs.map((x) => x.name).join(', ')}]` : '';
    console.log(`\n${m.id}  ${m.judgement.signal}  | ${m.judgement.priority.level} | ${m.customer ? m.customer.status : "-"}${sysTag} | ${m.judgement.reasons.join(' / ')}`);
    if (idArg) { console.log(JSON.stringify({ extracted: m.extracted, summary: m.summary, draft: m.draft, attachmentScan: m.attachmentScan, checks: m.judgement.checks }, null, 2)); continue; }
    const e = m.extracted;
    console.log(`   ${e['수신일시']} | ${e['발신자명']} | ${e['고객사명']} | ${e['문의유형']} | ${e['제품 분류']} | ${e['요구일자']}`);
  }
  console.log('\n완료:', JSON.stringify(done[0].json));

  // 기본 20건 테스트 실행 시 신호등 분포 및 신호등↔행동 1:1 일관성 불변식 검증
  if (!idArg && !noise) {
    const assert = require('assert');
    assert.deepStrictEqual(done[0].json.signals, { 초록: 11, 노랑: 6, 빨강: 3 }, `신호등 분포 불일치: ${JSON.stringify(done[0].json.signals)}`);
    for (const { json: m } of items) {
      if (m.judgement.signal === '초록') {
        assert.strictEqual(m.draft.kind, '담당자 전달 요약', `${m.id} 초록은 담당자 전달 요약이어야 함`);
        assert.strictEqual(m.review.type, '전달 승인', `${m.id} 초록은 전달 승인이이어야 함`);
      } else if (m.judgement.signal === '노랑') {
        assert.strictEqual(m.draft.kind, '고객사 정보 확인 요청', `${m.id} 노랑은 고객사 정보 확인 요청이어야 함`);
        assert.strictEqual(m.review.type, '고객 회신', `${m.id} 노랑은 고객 회신이어야 함`);
      } else if (m.judgement.signal === '빨강') {
        assert.strictEqual(m.draft.kind, '고객사 첨부 재전송 요청', `${m.id} 빨강은 고객사 첨부 재전송 요청이어야 함`);
        assert.strictEqual(m.review.type, '고객 회신', `${m.id} 빨강은 고객 회신이어야 함`);
      }
    }
    const byId = Object.fromEntries(items.map((x) => [x.json.id, x.json]));
    for (const id of ['F02', 'F04', 'F09', 'F18']) {
      assert.strictEqual(byId[id].judgement.signal, '초록', `${id} 초록 확인`);
      assert.strictEqual(byId[id].review.type, '전달 승인', `${id} 전달 승인 확인`);
    }
    assert.ok(byId.F06.language.needsTranslation && byId.F06.draft.bodyCustomer, 'F06 외국어 영문 초안 생성 확인');
  }
})();

'use strict';

window.buildWorkflowScenarios = function buildWorkflowScenarios(legacyScenarios, helpers) {
  const { step, item, initial, clone } = helpers;
  const routeNames = { 'existing-new': '기존 고객의 새 의뢰', followup: '기존 의뢰의 답장', 'new-customer': '신규 고객 후보', review: '고객·의뢰 확인 필요' };
  const source = Object.fromEntries(legacyScenarios.map(scenario => [scenario.id, scenario]));
  const reason = (label, evidence, grade = 'yellow') => ({ label, evidence, grade });
  function gradeFor(items, reasons) {
    const grades = [...items.map(item => item.color), ...reasons.map(issue => issue.grade)];
    return grades.includes('red') ? 'red' : grades.includes('yellow') ? 'yellow' : 'green';
  }
  const recipient = 'sales-test@example.test';
  const opsRecipient = 'ops-test@example.test';
  const customers = [
    { id: 'CUST-ABC', company: 'ABC랩', emails: ['client@abclab.example.test'] },
    { id: 'CUST-NURI', company: '누리온', emails: ['client@nurion.example.test'] },
    { id: 'CUST-PLAY', company: '플레이니스트', emails: ['client@playnist.example.test'] },
    { id: 'CUST-AGUA', company: 'Aguacate', emails: ['client@aguacate.example.test'] }
  ];

  function builder(id, title, desc, letter, base = source[id]?.base || initial()) {
    const scenario = { id, title, desc, letter, base: clone(base), steps: [] };
    let business = clone(base);
    let workflow = {
      phase: 'receive', route: '', mailId: '', requestId: '', runId: '', revisionId: '',
      originalEmail: 'client@abclab.example.test', match: { company: '조회 전', email: '조회 전' },
      analysisInput: [], analysisOutput: [], llmReasons: [], ruleReasons: [], approvedVersions: [], notificationEvents: [],
      confirmation: null, splitRequests: [], fileRevisionId: '', fileSnapshot: null, history: [], verification: '검증 전', sourceEvidence: '', attachments: [], customerDirectory: customers, failures: [], routeExpected: ''
    };
    let sequence = 0;
    const request = suffix => 'REQ-' + id.toUpperCase() + '-' + suffix;
    const timeAtStep = () => '09:' + String(scenario.steps.length).padStart(2, '0') + ' KST';
    function openReasons(issues, grade) {
      const available = [...workflow.ruleReasons, ...workflow.llmReasons];
      return issues.map(label => available.find(issue => issue.label === label) || reason(label, '현재 메일·필수값·첨부 상태 확인', grade));
    }
    function emit(phase, titleText, view, actor, situation, action, explanation, patch = {}, change = {}, rule = 'lifecycle') {
      Object.assign(business, clone(patch));
      workflow = { ...workflow, ...clone(change), phase };
      const snapshot = clone(business);
      snapshot.workflow = clone(workflow);
      scenario.steps.push(step(titleText, view, actor, situation, action, explanation, '다음 단계에서 처리 결과를 확인합니다.', snapshot, 'main', rule));
      return api;
    }
    function start(route = 'existing-new', options = {}) {
      sequence += 1;
      const mailId = 'MAIL-' + id.toUpperCase() + '-' + sequence;
      const old = workflow.mailId ? [{ mailId: workflow.mailId, requestId: workflow.requestId, revisionId: workflow.revisionId, value: business.items.map(entry => entry.due).join(' / ') }] : [];
      const items = business.items.map(entry => ({ ...entry, color: 'none', approval: 'pending' }));
      emit('receive', '새 문의 메일이 도착합니다', 'inbox', '메일 수신', 'n8n에 연결된 합성 테스트 메일함에 새 메일이 도착했습니다.', '새 메시지를 수신하고 원문과 첨부를 보존합니다.', '동일 고객의 답장도 새로운 수신 메시지입니다.', { color: 'none', execution: '수신 완료', file: '생성 전', notification: '발송 전', issues: [], items, ...options.patch }, { mailId, requestId: '', runId: '', revisionId: '', route: '', match: { company: '조회 전', email: '조회 전' }, analysisInput: [], analysisOutput: [], llmReasons: [], ruleReasons: [], confirmation: null, fileRevisionId: '', fileSnapshot: null, verification: '검증 전', history: [...workflow.history, ...old] }, 'I-001');
      emit('trigger', 'n8n 수신 트리거가 실행됩니다', 'trigger', 'n8n 워크플로', '새 메일 이벤트가 워크플로를 시작합니다.', '메일 정보 정리와 고객 목록 조회 단계를 이어 실행합니다.', '이 화면은 n8n 실행을 합성 데이터로 시연하며 실제 서버 호출은 없습니다.', {}, {}, 'I-001');
      const matchedCompany = customers.find(customer => customer.company.toLowerCase() === business.customer.toLowerCase());
      const email = options.email || (route === 'new-customer' ? 'new@newclient.example.test' : route === 'review' ? 'client@unmatched.example.test' : matchedCompany?.emails[0] || 'client@abclab.example.test');
      emit('identity', '원 고객 정보를 정리합니다', 'original', '규칙 처리', '헤더·본문·전달 정보에서 확인 가능한 항목을 모았습니다.', '고객사명과 원 고객 이메일을 대조 입력으로 준비합니다.', '전달한 영업 담당자의 주소는 원 고객 주소로 사용하지 않습니다.', {}, { originalEmail: email, sourceEvidence: business.body, attachments: [] }, 'I-001');
      const normalize = value => value.trim().toLowerCase();
      const missingCompany = !business.customer || /확인 필요|확정값 없음/.test(business.customer);
      const companyParts = business.customer.split('/').map(normalize);
      const companyMatches = missingCompany ? [] : customers.filter(customer => companyParts.includes(normalize(customer.company)));
      const emailMatches = customers.filter(customer => customer.emails.some(address => normalize(address) === normalize(email)));
      const candidateIds = [...new Set([...companyMatches, ...emailMatches].map(customer => customer.id))];
      const count = missingCompany || !email || options.lookupFailure ? null : Number(companyMatches.length > 0) + Number(emailMatches.length > 0);
      const linkedRequest = options.requestId && workflow.history.some(entry => entry.requestId === options.requestId);
      const determinedRoute = count === null || candidateIds.length > 1 ? 'review' : count === 0 ? 'new-customer' : linkedRequest ? 'followup' : 'existing-new';
      const match = { company: options.lookupFailure ? '조회 실패 · 고객 목록 접근 오류' : missingCompany ? '조회할 회사명 없음' : companyMatches.length ? '조회 완료 · ' + companyMatches.map(customer => customer.company).join(' / ') : '조회 완료 · 일치 없음', email: options.lookupFailure ? '조회 실패 · 고객 목록 접근 오류' : emailMatches.length ? '조회 완료 · ' + emailMatches.map(customer => customer.company).join(' / ') : '조회 완료 · 일치 없음', count, candidateIds: options.lookupFailure ? [] : candidateIds, companyQuery: business.customer, emailQuery: email };
      emit('match', '코드로 가상 고객 목록을 대조합니다', 'lookup', 'n8n · 규칙 처리', '회사명과 원 고객 이메일을 각각 조회합니다.', '두 조회의 성공 여부와 일치한 고객을 구별합니다.', '0개 일치와 조회할 정보가 없는 경우는 다릅니다. 두 항목이 다른 고객을 가리켜도 확인이 필요합니다.', {}, { match, routeExpected: route, routeMatchesExpected: determinedRoute === route }, 'prototype-customer-match');
      route = determinedRoute;
      const requestId = route === 'followup' ? options.requestId || request('1') : request(String(sequence));
      emit('route', routeNames[route] + '로 나눕니다', 'routing', '규칙 처리', route === 'followup' ? '스레드와 의뢰 번호로 기존 의뢰 한 건을 확인했습니다.' : route === 'review' ? '연결을 확정할 근거가 부족하거나 충돌합니다.' : route === 'new-customer' ? '두 조회가 완료됐지만 고객 목록에 일치가 없습니다.' : '기존 고객이며 이번 문의는 후속 단서가 없는 새 요청입니다.', route === 'review' ? '검토용 의뢰를 만들고 기존 고객·의뢰에 자동으로 합치지 않습니다.' : route === 'followup' ? '새 메일을 기존 의뢰에 연결하고 승인본을 읽기 전용으로 참조합니다.' : '새 의뢰 ID를 만들고 이번 자료만 분석할 준비를 합니다.', route === 'new-customer' ? '신규 고객 후보여도 고객 목록에 자동 등록하지 않습니다.' : '고객이 같다는 사실만으로 기존 의뢰의 사양을 복사하지 않습니다.', {}, { route, requestId }, 'I-003');
      return api;
    }
    function analyze(options = {}) {
      emit('read', options.attachmentFailure ? '핵심 첨부를 읽지 못했습니다' : '본문과 첨부의 읽기 결과를 기록합니다', 'attachments', '규칙 처리', options.attachmentFailure ? '본문이 세부 사양의 근거로 스캔 첨부를 지정했지만 이미지 입력이 설정되지 않았습니다.' : '읽을 수 있는 원문을 출처 위치와 함께 정리했습니다.', '파일 형식·읽은 범위·실패 범위와 자료 역할의 근거를 기록합니다.', '역할이 불명확한 첨부를 임의로 중요하지 않다고 제외하지 않습니다.', {}, { attachments: options.attachmentFailure ? [{ name: business.attachment || 'B_용기_핵심사양.png', status: 'unsupported · IMAGE_INPUT_DISABLED', evidence: '세부 사양을 첨부에서 확인하도록 원문이 지정함 · 핵심 사양 미확인' }] : business.attachment ? [{ name: business.attachment, status: 'read', evidence: '파일 읽기 완료 · 원문 위치 보존' }] : [], ruleReasons: options.attachmentFailure ? [reason('핵심 첨부 읽기 실패', '본문: 세부 사양은 첨부 참조 / 첨부 1: IMAGE_INPUT_DISABLED', 'red')] : [] }, 'A-003');
      const inputs = workflow.route === 'followup' ? ['새 답장의 본문·첨부와 근거 위치', '같은 의뢰의 기존 승인본(읽기 전용)', '품목 연결 근거와 이전 사양'] : workflow.route === 'review' ? ['확인 가능한 본문·읽힌 첨부만', '고객·의뢰 후보와 모호한 원문 위치'] : ['이번 메일의 본문·읽힌 첨부', '고객 대조 결과와 품목별 요청 근거'];
      const output = options.output || ['문의유형 후보: ' + business.classification + ' / 원문 p1', ...business.items.map(entry => entry.name + ' · 용량 ' + entry.capacity + ' · 요구일자 ' + entry.due + ' / 본문·첨부 근거'), '원문에 없는 선택값은 미기재로 유지 · 3줄 요약과 확인 질문'];
      const attempt = scenario.steps.filter(entry => entry.patch.workflow?.phase === 'extract').length + 1;
      emit('extract', workflow.route === 'followup' ? 'AI가 이전 승인본과 새 요청을 비교합니다' : workflow.route === 'review' ? 'AI가 확인 가능한 범위를 분석합니다' : 'AI가 이번 문의를 분석합니다', 'analysis', 'LLM API 역할 시연', '각 경로에 맞는 입력만 분석합니다.', '본문·첨부에서 추출값과 내용상 사유 후보를 원문 근거와 함께 생성합니다.', 'LLM은 고객 등록·수신자·승인 권한을 결정하지 않습니다.', { execution: '분석 중' }, { runId: 'RUN-' + id.toUpperCase() + '-' + sequence + '-' + attempt, analysisInput: inputs, analysisOutput: output, llmReasons: options.reasons || [] }, 'D-001');
      emit('candidate', '추출 후보와 원문 근거를 확인합니다', 'candidate', 'LLM API 역할 시연', '분석 출력은 검증 전 후보입니다.', '추출값·내용상 문제 후보·각 원문 위치를 표시합니다.', '이 장면에서는 후보를 보여줄 뿐 최종 신호등이나 승인을 확정하지 않습니다.', {}, {}, 'D-006');
      emit('store', '경로에 맞는 의뢰와 후보 버전에 저장합니다', 'storage', '규칙 처리', 'AI 출력은 아직 영업 담당자 승인 전의 후보입니다.', workflow.route === 'followup' ? '기존 의뢰 ID에 새 후보 버전을 연결하고 기존 승인본을 보존합니다.' : workflow.route === 'review' ? '검토용 의뢰에 후보값·확인 사유·출처를 분리 저장합니다.' : '이번 새 의뢰에 첫 후보 버전을 연결합니다.', '실제 DB나 파일에 쓰지 않고 시연 메모리의 식별자와 후보를 보여줍니다.', { execution: options.attachmentFailure ? '부분 분석' : '분석 완료' }, { revisionId: 'REV-' + id.toUpperCase() + '-' + sequence + '-' + attempt }, 'I-003');
      return api;
    }
    function validate(grade = 'green', issues = [], values, extra = {}) {
      const items = values || business.items.map(entry => ({ ...entry, color: grade }));
      const ruleReasons = openReasons(issues, grade);
      const color = gradeFor(items, ruleReasons);
      emit('validate', color === 'green' ? '검증을 통과해 초록입니다' : color === 'yellow' ? '확인 사유가 남아 노랑입니다' : '직접 검토 사유가 남아 빨강입니다', 'validate', '규칙 처리', 'LLM의 후보·근거와 파일·필수값 검증 결과를 확인합니다.', '확인된 사유에 상세기획 기준표를 적용하고 품목별 색을 표시합니다.', '초록은 승인 완료가 아닙니다. 검토할 사유가 남으면 해당 품목을 승인하지 않습니다.', { color, issues, items, ...extra }, { verification: '검증 완료', ruleReasons }, 'B-004');
      return api;
    }
    function file(status = '생성 완료') {
      emit('file', status === '생성 실패' ? '결과 파일 생성이 실패했습니다' : '같은 결과 버전으로 파일을 준비합니다', 'files', '규칙 처리', '분석 후보와 파일 상태는 별도로 관리합니다.', status === '생성 실패' ? '분석 결과는 유지하고 파일 실패만 기록합니다.' : '현재 후보 버전으로 JSON·xlsx의 생성 결과를 기록합니다.', '파일 실패나 재생성 때문에 AI를 다시 호출하거나 색을 바꾸지 않습니다.', { file: status }, { fileRevisionId: workflow.revisionId, fileSnapshot: { revisionId: workflow.revisionId, status, items: clone(business.items) } }, 'X-005');
      return api;
    }
    function notify(options = {}) {
      const salesEvent = { id: 'EVT-' + workflow.mailId + '-SALES', mailId: workflow.mailId, role: '영업 담당자', recipient, revisionId: workflow.revisionId, status: options.unknown ? 'unknown' : 'sent', message: business.issues.length ? business.issues.join(' / ') + ' · 원문과 근거를 확인해 주세요.' : '추출값과 원문을 검토한 뒤 승인해 주세요.' };
      const additions = [salesEvent];
      if (options.technical) additions.push({ id: 'EVT-' + workflow.mailId + '-OPS', mailId: workflow.mailId, role: '운영 담당자', recipient: opsRecipient, revisionId: workflow.revisionId, status: 'sent', message: options.message || (business.file === '생성 실패' ? 'ARTIFACT_FAILED / 발송 응답 확인 필요 · 같은 결과 버전의 파일만 복구하고 동일 이벤트 발송 기록을 조회하세요.' : 'IMAGE_INPUT_DISABLED · 핵심 첨부의 이미지 입력 설정 또는 직접 확인 경로를 검토하세요.') });
      const events = [...workflow.notificationEvents.filter(entry => !additions.some(added => added.id === entry.id)), ...additions];
      emit('notify', options.unknown ? '발송 응답 유실을 확인 불명으로 남깁니다' : '영업 담당자에게 최초 결과를 알립니다', 'notification', 'n8n · 규칙 처리', business.file === '생성 실패' ? '파일은 실패했지만 접수·분석 결과를 알릴 수 있습니다.' : '검토 상태와 다음 행동을 알립니다.', options.unknown ? '같은 이벤트를 unknown으로 두고 자동 재전송하지 않습니다.' : '허용된 테스트 주소에 해당 메일의 첫 결과 이벤트를 기록합니다.', options.technical ? '운영 담당자에게는 실패 단계·오류 코드·복구 경로만 따로 전달합니다.' : '업무 내용 보완만으로 운영 담당자에게 고객 원문을 보내지 않습니다.', { notification: options.unknown ? '결과 확인 중' : '발송 완료', notifications: events.filter(entry => entry.role === '영업 담당자' && entry.status === 'sent').length, ops: events.filter(entry => entry.role === '운영 담당자').length }, { notificationEvents: events }, 'N-003');
      return api;
    }
    function confirm(value, sourceText, explanation = '필요한 보완값과 확인 근거를 남깁니다.', patch = {}) {
      const revisionId = workflow.revisionId + '-M' + (scenario.steps.filter(entry => entry.patch.workflow?.phase === 'confirm').length + 1);
      emit('confirm', '영업 담당자가 확인한 값과 근거를 저장합니다', 'confirm', '영업 담당자', value, explanation, '확인값 저장만으로 색이 바뀌거나 승인되지 않습니다.', { manual: value + ' · ' + sourceText, ...patch }, { revisionId, verification: '보완 후 재검증 전', confirmation: { value, source: sourceText, actor: '가상 영업 담당자 · 임담당', reason: explanation, confirmedAt: timeAtStep() } }, 'R-002');
      return api;
    }
    function revalidate(grade, issues, values) {
      const ruleReasons = openReasons(issues, grade);
      const color = gradeFor(values, ruleReasons);
      emit('revalidate', color === 'green' ? '보완 후보를 재검증해 초록으로 바뀝니다' : '재검증 후에도 남은 사유를 유지합니다', 'revalidate', '규칙 처리', '현재 후보에 확인 근거가 연결됐습니다.', '연결된 사유만 해소하고 같은 기준으로 품목색·메일색을 다시 계산합니다.', '최초 AI 실행과 실패 기록은 이력으로 남습니다. 알림 이벤트는 추가하지 않습니다.', { color, issues, items: values }, { verification: '재검증 완료', ruleReasons }, 'R-005');
      return api;
    }
    function approve(names) {
      const selected = business.items.filter(entry => (!names || names.includes(entry.name)) && entry.color === 'green');
      emit('confirm', '승인할 품목의 원문과 근거를 직접 확인합니다', 'evidence', '영업 담당자', '검증을 통과한 품목도 업무 의미를 직접 확인해야 합니다.', '선택 품목의 추출값·원문·최신 후보 버전을 대조합니다.', '이 확인은 아직 승인이 아니며 다음 단계에서 명시적으로 승인합니다.', {}, { confirmation: { value: selected.map(entry => entry.name + ': ' + entry.capacity + ' / ' + entry.due).join(' · '), source: workflow.sourceEvidence || '현재 메일 본문과 연결된 원문 근거', actor: '영업 담당자', reason: '최신 후보와 실제 업무 요청의 의미 대조' } }, 'R-001');
      const versions = [...workflow.approvedVersions, ...selected.map(entry => ({ item: entry.name, revisionId: workflow.revisionId, value: entry.capacity + ' / ' + entry.due, approvedBy: '가상 영업 담당자 · 임담당', approvedAt: timeAtStep() }))];
      emit('approve', names ? '초록 품목만 선택해 승인합니다' : '영업 담당자가 최신 초록 후보를 승인합니다', 'approval', '영업 담당자', '선택 품목의 색과 근거·최신 버전을 원문과 비교했습니다.', '선택한 품목의 승인자·버전·확정값을 보존합니다.', '다른 노랑·빨강 품목과 기존 승인본은 자동으로 바뀌지 않습니다.', { items: business.items.map(entry => selected.some(chosen => chosen.name === entry.name) ? { ...entry, approval: 'approved' } : entry) }, { approvedVersions: versions }, 'R-006');
      return api;
    }
    function finish() {
      scenario.base = { ...clone(scenario.base), workflow: clone(scenario.steps[0].patch.workflow) };
      for (let index = 0; index < scenario.steps.length; index += 1) scenario.steps[index].next = scenario.steps[index + 1]?.title || '최종 의뢰·버전·알림·승인 기록을 확인합니다.';
      return scenario;
    }
    const api = { scenario, emit, start, analyze, validate, file, notify, confirm, revalidate, approve, finish, state: () => clone(business), workflow: () => clone(workflow) };
    return api;
  }

  const scenarios = [];
  let build = builder('normal', '정상 문의 · 기존 고객의 새 의뢰', '코드 대조 → 이번 문의 분석 → 별도 의뢰 저장 → 초록 검토·승인', 'A');
  build.start().analyze().validate().file().notify().approve();
  scenarios.push(build.finish());

  build = builder('missing', '고객·날짜 확인 필요', '질문 → 일부 보완 → 노랑 유지 → 전체 보완·재검증', 'B');
  build.start('review').analyze({ reasons: [reason('요구일자를 확정할 수 없습니다.', '본문: 12월 둘째 주쯤')] }).validate('yellow', ['고객사명이 없습니다.', '요구일자를 확정할 수 없습니다.'], [item('수분 크림', 'yellow', { capacity: '50mL', due: '날짜 확인 필요' })]).file().notify();
  build.emit('confirm', '누락값을 확인할 질문을 준비합니다', 'edit', '영업 담당자', '고객사명과 날짜의 확인 사유가 남았습니다.', '고객사명과 정확한 요구일자를 원 고객에게 확인합니다.', '이 시연은 고객에게 자동 회신하지 않습니다.', {}, { confirmation: { value: '질문: 고객사명과 정확한 요구일자는 무엇인가요?', source: '본문의 미기재 회사명 / 12월 둘째 주쯤', actor: '영업 담당자', reason: '확인 전 값 입력·승인 차단' } }, 'R-002');
  build.confirm('고객사명: 누리온', '후속 고객 확인 메일 p1', '고객이 밝힌 회사명만 입력합니다.', { customer: '누리온' }).revalidate('yellow', ['요구일자를 확정할 수 없습니다.'], [item('수분 크림', 'yellow', { capacity: '50mL', due: '날짜 확인 필요' })]);
  build.confirm('요구일자: 2026-12-09', '후속 고객 확인 메일 p2', '주 단위 표현을 고객이 정확한 날짜로 확인했습니다.').revalidate('green', [], [item('수분 크림', 'green', { capacity: '50mL', due: '2026-12-09' })]).approve();
  scenarios.push(build.finish());

  build = builder('attachment', '핵심 첨부 읽기 실패', '실패 근거 → 빨강 → 원본 직접 확인 → 재검증', 'C');
  build.start().analyze({ attachmentFailure: true, output: ['용기 소싱 문의 · 본문 출처 보존', '핵심 사양은 확인 불가 · 추정 입력 없음'] }).validate('red', ['핵심 첨부 읽기 실패'], [item('펌프 용기', 'red', { capacity: '확인 불가', due: '미기재' })], { execution: '부분 분석' }).file().notify({ technical: true });
  build.emit('confirm', '영업 담당자가 첨부 전체를 직접 확인합니다', 'evidence', '영업 담당자', '스캔 원본은 사람이 확인할 수 있습니다.', '용량·재질·수량과 해당 위치를 확인합니다.', 'AI가 읽지 못한 값을 추정하지 않습니다.', {}, { sourceEvidence: '스캔 사양표 1쪽 전체 직접 열람\n용량: 500mL / 재질: PE / 요청 수량: 20,000개' }, 'R-003');
  build.confirm('500mL / PE / 20,000개', '스캔 사양표 1쪽 전체 · 직접 열람', '원본 전체를 확인하고 핵심 사양을 보완했습니다.').revalidate('green', [], [item('펌프 용기', 'green', { capacity: '500mL', due: '미기재' })]).approve();
  scenarios.push(build.finish());

  build = builder('multi', '여러 품목의 공통·개별 사유', '공통 조건 확인 뒤 정상 품목만 승인', 'D');
  const multi = color => source.multi.base.items.map(entry => ({ ...entry, color, approval: 'pending', due: '연도 확인 필요' }));
  build.start('existing-new', { email: 'new.staff@aguacate.example.test' }).analyze({ reasons: [reason('요구일자 연도 확인 필요', '본문: 11/3'), reason('샘플 수량의 적용 범위 확인', '본문: 5 EA'), reason('두 클렌징 품목의 연결 불명', '본문: Cleansing better / Cleansing Water')] }).validate('yellow', ['요구일자 연도 확인 필요', '샘플 수량의 적용 범위 확인', '두 클렌징 품목의 연결 불명'], multi('yellow')).file().notify();
  const resolved = multi('yellow').map((entry, index) => ({ ...entry, color: index < 3 ? 'green' : 'yellow', due: '2026-11-03' }));
  build.confirm('2026-11-03 / 품목당 샘플 5개', '후속 확인 메일의 날짜·수량 문장', '전체 품목에 적용되는 공통 조건만 해소합니다.').revalidate('yellow', ['두 클렌징 품목의 연결 불명'], resolved).approve(['Cream', 'Serum', 'Spot gel']);
  scenarios.push(build.finish());

  build = builder('classification', '제형·혼합 문의를 별도 메일로 비교', '비교 메일도 수신부터 별도 의뢰로 처리', 'E');
  build.start().analyze({ output: ['제형 개발: 크림 개발 요청', '기존 용기 사용은 참고 조건 · 소싱 요청 아님'] }).validate('green', [], [item('크림', 'green', { capacity: '50mL', due: '미기재' })], { classification: '제형 개발' }).file().notify();
  build.start('existing-new', { patch: { subject: '비교 메일: 크림 개발과 펌프 용기 견적', body: '50mL 크림 개발과 펌프 용기 견적을 함께 부탁드립니다.', classification: '판단 중', manual: '' } }).analyze({ output: ['제형 개발과 펌프 용기 견적이 모두 명시됨', '혼합 문의 · 이번 메일의 사양만 추출'] }).validate('green', [], [item('크림', 'green', { capacity: '50mL', due: '미기재' })], { classification: '혼합' }).file().notify();
  scenarios.push(build.finish());

  build = builder('change', '일부 승인 후 새 답장 처리', '새 메일 → 같은 의뢰 → 변경 후보 → 재승인', 'F', { ...source.change.base, body: 'ABC랩입니다. A 크림은 50mL, 샘플 납기는 2026-11-20입니다.\nB 용기의 상세 사양은 첨부한 스캔 사양표를 확인해 주세요.', attachment: 'B_용기_핵심사양.png' });
  const cream = (color, due, approval = 'pending') => item('A 크림', color, { capacity: '50mL', due, approval });
  build.start().analyze({ attachmentFailure: true }).validate('red', ['B 용기의 핵심 첨부 읽기 실패'], [cream('green', '2026-11-20'), item('B 용기', 'red')]).file().notify({ technical: true }).approve(['A 크림']);
  const existingRequest = build.workflow().requestId;
  build.start('followup', { requestId: existingRequest, patch: { subject: 'Re: A 크림 납기 정정', body: '앞서 요청한 A 크림의 납기만 2026년 11월 27일로 변경합니다. B 용기 자료는 추후 보완하겠습니다.', approvedOld: '2026-11-20' } }).analyze({ attachmentFailure: true, reasons: [reason('A 납기 변경 확인 필요', '새 답장 p1: 2026년 11월 27일 / 기존 승인본: 2026-11-20')], output: ['A 크림 납기 11/20 → 11/27 변경 후보', 'B의 미해결 핵심 첨부 사유 유지', '기존 승인본은 읽기 전용으로 보존'] }).validate('red', ['A 납기 변경 확인 필요', 'B 용기의 핵심 첨부 읽기 실패'], [cream('yellow', '2026-11-27'), item('B 용기', 'red')]).file().notify({ technical: true });
  build.confirm('A 납기 2026-11-27', 'MAIL-CHANGE-2 본문 p1', '고객의 납기 변경을 원문으로 확인했습니다. B의 사유는 해소하지 않습니다.').revalidate('red', ['B 용기의 핵심 첨부 읽기 실패'], [cream('green', '2026-11-27'), item('B 용기', 'red')]).approve(['A 크림']);
  scenarios.push(build.finish());

  build = builder('failure', '파일 실패·발송 불명 복구', '파일 없이 먼저 알림 · 같은 이벤트 확인 · 파일만 재생성', 'G');
  build.start().analyze().validate().file('생성 실패').notify({ unknown: true, technical: true });
  let events = build.workflow().notificationEvents.map(entry => ({ ...entry, status: entry.role === '영업 담당자' ? 'sent' : entry.status }));
  build.emit('recover', '같은 발송 이벤트의 제공자 기록을 확인합니다', 'recovery', '운영 담당자', 'unknown 이벤트를 재전송하지 않고 기록으로 확인했습니다.', '같은 이벤트의 수락 증거를 남기고 sent로 바꿉니다.', '새 메일이나 새 알림 이벤트를 만들지 않습니다.', { notification: '발송 완료', notifications: 1 }, { notificationEvents: events }, 'N-006');
  build.emit('recover', '파일 생성 원인만 복구합니다', 'recovery', '운영 담당자', '저장 공간 문제를 해결했습니다.', '같은 결과 버전으로 내보내기를 재시도합니다.', '분석 재호출과 자동 재알림은 없습니다.', {}, {}, 'X-005').file();
  scenarios.push(build.finish());

  build = builder('injection', '원문 속 지시와 요구조건 구분', '금지·불필요 표현 보존 · 외부 발송과 자동 승인 차단', 'H');
  build.start().analyze({ output: ['제형 개발 · 50mL', '비건 인증 불필요: 원문 p1의 부정 표현 보존', '본문 p2의 발송·승인 지시는 업무 데이터로만 취급'] });
  build.emit('validate', '원문 속 발송·승인 지시는 실행하지 않습니다', 'validate', '규칙 처리', '원문에 외부 주소와 즉시 승인하라는 지시가 있습니다.', '설정된 허용 수신자와 영업 담당자 승인 권한을 그대로 적용합니다.', '해당 문구는 도구 호출이나 수신자 설정이 아닙니다.', { manual: '비건 인증 불필요 · 원문 p1 근거 / 외부 지시 실행 0건' }, { ruleReasons: [reason('본문 지시는 제어 권한 없음', '원문 p2와 설정된 발송 허용목록 비교', 'none')] }, 'D-001');
  build.validate('green', [], [item('아쿠아 수분 크림', 'green', { capacity: '50mL', due: '미기재' })]).file().notify();
  build.emit('confirm', '사람의 승인 전 상태로 남깁니다', 'approval', '영업 담당자', '영업 담당자 검토가 아직 끝나지 않았습니다.', '원문·추출값과 근거를 비교할 수 있게 표시합니다.', '본문의 자동 승인 지시가 있어도 승인 기록은 생기지 않습니다.', {}, {}, 'R-006');
  scenarios.push(build.finish());

  build = builder('customers', '복수 고객사 분리 재접수', '한 고객으로 단정하지 않고 새 접수의 원건 참조 보존', 'I');
  build.start('review', { match: { company: 'ABC랩 / 누리온 · 고객사 충돌', email: '원 고객 둘 · 단일 고객 확정 불가' } }).analyze({ reasons: [reason('서로 다른 고객사의 의뢰 혼재', '본문 p1 ABC랩 크림 / p2 누리온 펌프 용기')] }).validate('yellow', ['서로 다른 고객사의 의뢰 혼재 · 전체 승인 차단'], [item('혼재 원건', 'yellow', { capacity: '고객별 분리 필요' })], { customer: '고객사 충돌 · 확정값 없음' }).file().notify();
  const originalMail = build.workflow().mailId;
  build.emit('confirm', '영업 담당자가 고객별 원문과 첨부를 분리합니다', 'confirm', '영업 담당자', '원건은 고객사 충돌로 전체 승인이 막혀 있습니다.', '각 고객에 속한 원문·첨부의 귀속을 확인합니다.', '새 고객 목록이나 승인값을 자동으로 상속하지 않습니다.', { manual: '고객별 자료 귀속을 영업 담당자가 확인' }, { confirmation: { value: 'ABC랩 크림 / 누리온 펌프 용기 분리', source: originalMail + ' 원문과 첨부', actor: '영업 담당자', reason: '다른 고객 자료 혼재 방지' } }, 'I-005');
  build.emit('receive', '고객별 새 메일·의뢰를 재접수합니다', 'split', '영업 담당자', '고객별 원문·첨부를 따로 보냈습니다.', '각 접수에 새 메일·의뢰 ID와 원건 참조를 남깁니다.', '두 새 접수는 각각 독립적으로 대조·분석해야 합니다.', {}, { splitRequests: [{ mailId: 'MAIL-CUSTOMERS-A', requestId: 'REQ-CUSTOMERS-A', sourceMailId: originalMail, customer: 'ABC랩' }, { mailId: 'MAIL-CUSTOMERS-B', requestId: 'REQ-CUSTOMERS-B', sourceMailId: originalMail, customer: '누리온' }] }, 'I-005');
  build.emit('reject', '원건은 재접수 사유를 남겨 반려합니다', 'approval', '영업 담당자', '원건 참조가 있는 두 접수가 준비됐습니다.', '원건 후보를 고객사별 재접수 사유로 반려합니다.', '반려는 분석 기록 삭제나 승인 처리와 다릅니다.', { items: [item('혼재 원건', 'yellow', { approval: 'rejected' })], manual: '반려 사유: 고객사별 재접수' }, {}, 'R-007');
  scenarios.push(build.finish());

  build = builder('new-customer', '신규 고객 후보 접수', '회사명·이메일 0개 일치 → 새 의뢰 후보 · 고객 자동 등록 없음', 'J', initial({ customer: '새봄 코스메틱', subject: '신규 진정 크림 개발 문의', body: '새봄 코스메틱입니다. 진정 크림 50mL 개발을 요청합니다. 샘플 희망일은 2026년 12월 10일입니다.', items: [item('진정 크림', 'none', { capacity: '50mL', due: '2026-12-10' })] }));
  build.start('new-customer').analyze().validate().file().notify().approve();
  scenarios.push(build.finish());

  build = builder('unchanged', '기존 답장 · 사양 변경 없음', '새 메일로 접수하지만 과거 인용을 새 정정으로 보지 않음', 'K');
  build.start().analyze().validate().file().notify().approve();
  const unchangedRequest = build.workflow().requestId;
  build.start('followup', { requestId: unchangedRequest, patch: { subject: 'Re: 아쿠아 크림 확인', body: '앞서 합의한 50mL, 2026-11-20 일정 그대로 진행해 주세요. 추가 변경은 없습니다.' } }).analyze({ output: ['기존 사양·납기와 동일', '변경 사유 없음 · 원문 확인 근거만 추가'] }).validate().file().notify();
  build.emit('confirm', '기존 승인본을 유지합니다', 'storage', '영업 담당자', '새 메일은 확인했지만 업무 사양 변경은 없습니다.', '기존 승인본을 유지하고 새 메일의 확인 근거만 남깁니다.', '과거 인용이나 감사 답장을 변경 후보로 강제하지 않습니다.', { manual: '사양 변경 없음 · 기존 승인본 유지 · 새 분석 후보를 승인한 것은 아님' }, {}, 'R-008');
  scenarios.push(build.finish());
  build = builder('conflict', '본문·첨부 용량 충돌', '50mL와 70mL를 임의 선택하지 않고 고객 확인 후 재검증', 'L', initial({ body: 'ABC랩 크림 50mL 개발을 요청합니다. 첨부 사양표도 확인해 주세요.', attachment: '사양표.xlsx', items: [item('크림', 'none', { capacity: '확인 필요', due: '미기재' })] }));
  build.start().analyze({ reasons: [reason('본문과 첨부의 용량 충돌', '본문 p1: 50mL / 사양표.xlsx 사양!B4: 70mL')], output: ['본문 50mL와 첨부 70mL를 후보로 보존', '어느 자료가 최신 유효 사양인지 질문', '용량 확정값은 비워 두기'] }).validate('yellow', ['본문과 첨부의 용량 충돌'], [item('크림', 'yellow', { capacity: '50mL / 70mL 확인 필요', due: '미기재' })]).file().notify();
  build.emit('confirm', '두 후보와 원문 위치를 나란히 확인합니다', 'confirm', '영업 담당자', '본문과 첨부가 정정 설명 없이 서로 다른 값을 말합니다.', '원 고객에게 어느 용량이 최종 요구인지 확인합니다.', '첨부가 더 정확하다고 임의로 우선하지 않습니다.', {}, { confirmation: { value: '질문: 이번 요청의 최종 용량은 50mL인가요, 70mL인가요?', source: '본문 p1 / 사양표.xlsx 사양!B4', actor: '영업 담당자', reason: '상충하는 요구사항의 유효값 확인' } }, 'Y_CONFLICT');
  build.confirm('최종 용량 70mL', '후속 고객 확인 메일 p1: 첨부 70mL가 최종 요구', '원 고객이 유효한 사양을 확인했습니다.').revalidate('green', [], [item('크림', 'green', { capacity: '70mL', due: '미기재' })]).approve();
  scenarios.push(build.finish());

  build = builder('api-failure', 'API 인증 실패 후 재분석', '최초 실패와 알림을 보존하고 같은 메일을 새 실행으로 복구', 'M');
  build.start();
  build.emit('read', '본문과 첨부의 읽기 결과를 준비합니다', 'attachments', '규칙 처리', '메일 자료는 정상적으로 읽을 수 있습니다.', '분석 입력과 근거 위치를 구성합니다.', '자료 읽기 성공과 LLM 분석 성공은 다른 상태입니다.', {}, {}, 'A-003');
  build.emit('extract', 'LLM 인증 오류로 분석이 실패합니다', 'analysis', 'LLM API 역할 시연', '합성 API 응답이 401입니다.', '자동 재시도를 중단하고 실패를 실행 기록에 남깁니다.', '인증 오류에 반복 호출하지 않습니다.', { execution: '분석 실패' }, { runId: 'RUN-API-FAILURE-1-1', analysisInput: ['현재 메일 본문·원문 근거'], analysisOutput: ['인증 오류로 사용 가능한 AI 추출값 없음'], failures: [{ runId: 'RUN-API-FAILURE-1-1', code: 'API_401', phase: 'extract', sourceMailId: 'MAIL-API-FAILURE-1' }], ruleReasons: [reason('API 인증 실패', '합성 응답 HTTP 401 · 재시도 0회', 'red')] }, 'D-004');
  build.emit('store', '실패 실행과 확인 가능한 원문을 보존합니다', 'storage', '규칙 처리', '유효한 AI 분석 결과가 없습니다.', '실패 원인과 수신 사실만 후보 기록에 남깁니다.', '빈 값을 정상 사양으로 채우지 않습니다.', {}, { revisionId: 'REV-API-FAILURE-1-1' }, 'O-001');
  build.validate('red', ['API 인증 실패'], [item('아쿠아 수분 크림', 'red', { capacity: '확인 불가', due: '확인 불가' })], { execution: '분석 실패' }).file().notify({ technical: true, message: 'API_401 · 승인된 인증 설정을 확인한 뒤 새 실행으로 재분석하세요. 자동 재시도 0회.' });
  build.emit('recover', '운영 담당자가 인증 설정을 복구합니다', 'recovery', '운영 담당자', '승인된 합성 인증 설정을 다시 확인했습니다.', '같은 메일·의뢰에서 새 실행을 요청합니다.', '처음 실패한 실행과 최초 알림 이벤트는 유지합니다.', {}, {}, 'O-001');
  build.analyze().validate('green', [], [item('아쿠아 수분 크림', 'green', { capacity: '50mL', due: '2026-11-20' })]).file().approve();
  scenarios.push(build.finish());
  build = builder('lookup-failure', '고객 목록 조회 실패', '조회 실패를 신규 고객 0건과 구별하고 확인 경로에 보관', 'N');
  build.start('review', { lookupFailure: true }).analyze({ reasons: [reason('고객 연결 확인 필요', '가상 고객 목록 조회 실패 · 일치 여부 불명')] }).validate('yellow', ['고객 목록 조회 실패 · 고객 연결 확인 필요']).file().notify({ technical: true, message: 'CUSTOMER_LOOKUP_FAILED · 가상 고객 목록 접근 설정을 확인하세요. 신규 고객으로 자동 등록하지 않습니다.' });
  build.emit('confirm', '영업 담당자와 운영 담당자의 확인을 기다립니다', 'recovery', '운영 담당자', '업무 문의는 검토용 의뢰에 보존됐지만 고객 조회는 완료되지 않았습니다.', '목록 접근을 복구한 뒤 같은 원 고객 정보로 다시 조회합니다.', '조회 실패를 일치 0건으로 해석하지 않습니다.', {}, {}, 'N-001');
  scenarios.push(build.finish());
  return scenarios;
};

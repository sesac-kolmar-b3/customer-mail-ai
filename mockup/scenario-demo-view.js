'use strict';

window.renderDemoScreen = function renderDemoScreen(s, step, { esc, badge, table, issues, nextView, nextPhase }) {
  const workflow = s.workflow || {};
  const routeNames = {
    'existing-new': '기존 고객의 새 의뢰',
    followup: '기존 의뢰의 답장',
    review: '고객·의뢰 확인 필요',
    'new-customer': '신규 고객 후보'
  };
  const first = s.items[0];
  const metadata = entries => `<dl class="meta workflow-rows">${entries.map(([label, value]) =>
    `<dt>${esc(label)}</dt><dd>${esc(value || '—')}</dd>`).join('')}</dl>`;
  const title = `<div class="screen-title"><h3>${esc(s.subject)}</h3><span id="review-status">${badge(s.color)}</span></div>
    <p class="screen-sub">${esc(s.customer)} · ${esc(workflow.mailId || '수신 식별 전')} · ${esc(s.execution)}</p>`;
  const context = workflow.route ? `<div class="workflow-context"><span>${esc(routeNames[workflow.route] || workflow.route)}</span>
    ${workflow.requestId ? `<strong>${esc(workflow.requestId)}</strong>` : ''}
    ${workflow.revisionId ? `<span>${esc(workflow.revisionId)}</span>` : ''}</div>` : '';
  const currentRecord = metadata([
    ['메일', workflow.mailId], ['의뢰', workflow.requestId], ['분석 실행', workflow.runId], ['결과 버전', workflow.revisionId]
  ]);
  const note = (text, color = '') => text ? `<p class="notice ${color}">${esc(text)}</p>` : '';
  const list = (heading, values = []) => values.length
    ? `<section class="workflow-block"><h4>${heading}</h4><ul class="workflow-list">${values.map(value => `<li>${esc(value)}</li>`).join('')}</ul></section>` : '';
  const reasons = (heading, rows = []) => rows.length
    ? `<section class="workflow-block"><h4>${heading}</h4><ul class="workflow-evidence">${rows.map(row =>
      `<li><strong>${esc(row.label)}</strong>${row.grade ? badge(row.grade) : ''}
      ${row.evidence ? `<p>${esc(row.evidence)}</p>` : ''}</li>`).join('')}</ul></section>` : '';
  const confirmed = workflow.confirmation;
  const confirmation = confirmed ? metadata([
    ['확인값', confirmed.value], ['출처', confirmed.source], ['확인자', confirmed.actor], ['확인 사유', confirmed.reason],
    ...(confirmed.confirmedAt ? [['확인 시각', confirmed.confirmedAt]] : [])
  ]) : '';
  const approvals = (workflow.approvedVersions || []).length ? `<section class="workflow-block"><h4>보존한 승인 기록</h4>
    <ul class="workflow-evidence">${workflow.approvedVersions.map(version =>
      `<li><strong>${esc(version.item)} · ${esc(version.revisionId)}</strong><p>${esc(version.value)}</p>
      <small>${esc([version.approvedBy, version.approvedAt].filter(Boolean).join(' / '))}</small></li>`).join('')}</ul></section>` : '';
  const history = (workflow.history || []).length ? `<section class="workflow-block"><h4>이전 메일·결과 이력</h4>
    <ul class="workflow-evidence">${workflow.history.map(entry => typeof entry === 'string' ? `<li>${esc(entry)}</li>` :
      `<li><strong>${esc([entry.mailId, entry.requestId, entry.revisionId].filter(Boolean).join(' / '))}</strong>
      <p>${esc(entry.value || entry.reason || '')}</p></li>`).join('')}</ul></section>` : '';
  const failures = (workflow.failures || []).length ? `<section class="workflow-block"><h4>보존된 분석 실패</h4>
    <ul class="workflow-evidence">${workflow.failures.map(entry =>
      `<li><strong>${esc(entry.code)}</strong><p>${esc([entry.sourceMailId, entry.runId].filter(Boolean).join(' / '))}</p></li>`).join('')}</ul></section>` : '';
  const previewAction = (label, id, allowed) => `<div class="actions"><button type="button" id="${id}" class="button ${id === 'approve' ? 'primary' : ''}" ${allowed ? 'data-next' : 'disabled'}>${label}</button></div>`;
  const previews = { sent: '발송 확인', unknown: '발송 결과 불명', failed: '발송 실패', queued: '발송 예정', pending: '발송 예정', suppressed: '발송 없음' };
  const events = workflow.notificationEvents || [];
  function notificationRecords() {
    return `<section class="workflow-block" id="notification-target"><h4>발송 기록 미리보기</h4>
      ${events.length ? `<div class="table-wrap" tabindex="0"><table><thead><tr><th>수신 역할·테스트 주소</th><th>이벤트·버전</th><th>발송 상태</th></tr></thead>
      <tbody>${events.map(event => `<tr><td>${esc(event.role)}<br><small>${esc(event.recipient)}</small></td>
      <td>${esc(event.id)}<br><small>${esc([event.mailId, event.revisionId].filter(Boolean).join(' / '))}</small></td>
      <td>${esc(previews[event.status] || event.status)}${event.message ? `<br><small>${esc(event.message)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p>아직 발송 이벤트가 없습니다.</p>'}</section>`;
  }

  switch (s.view) {
    case 'inbox':
      return `<div class="screen-title"><h3>수신 메일</h3><span class="mode">새 메일 1건</span></div>
        <p class="screen-sub">공용 테스트 메일함</p><div class="table-wrap"><table><thead><tr><th>고객 문의</th><th>수신 기록</th><th>검토 상태</th></tr></thead>
        <tbody><tr id="mail-row"><td><button class="row-link" type="button" data-next>${esc(s.subject)}<small>${esc(s.sender)}</small></button></td><td>${esc(workflow.mailId || '접수 대기')}</td><td>${badge(s.color)}</td></tr></tbody></table></div>
        ${note('새 문의가 도착했습니다. 수신 트리거가 다음 처리를 시작합니다.')}`;
    case 'trigger':
      return title + `<section class="workflow-block" id="pipeline"><h4>메일 수신 트리거</h4>${currentRecord}
        ${note('n8n 워크플로의 시작을 보여주는 모의 기록입니다.')}</section>`;
    case 'original':
    case 'identity':
      return title + metadata([['수신 메일 발신자', s.sender], ['원 고객 이메일', workflow.originalEmail || '확인하지 못함'], ['받는 곳', '공용 테스트 메일함']])
        + `<div class="mail-text" id="source">${esc(s.body)}</div>` + (s.attachment ? `<div class="attachment">첨부: ${esc(s.attachment)}</div>` : '');
    case 'lookup':
    case 'match':
      return title + `<section class="workflow-block" id="customer-lookup"><h4>가상 고객 목록 대조</h4>${metadata([
        ['고객사명 조회', workflow.match?.company], ['원 고객 이메일', workflow.originalEmail || '확인하지 못함'],
        ['이메일 조회', workflow.match?.email],
        ['일치 항목 수', Number.isInteger(workflow.match?.count) ? workflow.match.count + '개' : '두 항목의 대조 미완료'],
        ['대조 결과', workflow.match?.candidateIds?.join(' / ') || '다음 단계에서 의뢰 경로를 결정']
      ])}</section>` + note('미조회는 일치 0건과 구분합니다.');
    case 'routing':
    case 'route':
      return title + `<section class="workflow-block" id="route-decision"><h4>${esc(routeNames[workflow.route] || '의뢰 연결 확인')}</h4>${currentRecord}</section>` + note(step.fn);
    case 'attachments':
    case 'read': {
      const attachments = workflow.attachments || [];
      return title + context + `<section class="workflow-block" id="attachment-status"><h4>읽은 자료와 범위</h4>
        ${attachments.length ? `<ul class="workflow-evidence">${attachments.map(file =>
          `<li><strong>${esc(file.name)}</strong><p>${esc(file.status)}${file.evidence ? ` · ${esc(file.evidence)}` : ''}</p></li>`).join('')}</ul>` : ''}
        ${list('분석에 넘길 자료', workflow.analysisInput)}
        </section>`;
    }
    case 'analysis':
    case 'candidate':
    case 'extract':
      return title + context + `<div id="pipeline">${list('분석 입력', workflow.analysisInput)}${list('추출 결과 후보', workflow.analysisOutput)}
        ${reasons('LLM이 찾은 사유 후보와 원문 근거', workflow.llmReasons)}</div>`;
    case 'storage':
    case 'store':
      return title + context + `<section class="workflow-block" id="storage-record"><h4>분석 후보 저장 기록</h4>${currentRecord}</section>`
        + list('남긴 내용', workflow.analysisOutput) + history + failures + approvals + note(step.fn);
    case 'validate':
    case 'revalidate':
      return title + context + `<div id="validation-record">${reasons('검증 결과와 확인할 사유', workflow.ruleReasons)}
        ${issues(s)}${s.items.length ? table(s) : ''}</div>`;
    case 'notification':
    case 'notify': {
      const unknown = events.some(event => ['unknown', '발송 결과 불명', '결과 확인 중'].includes(event.status));
      return title + context + notificationRecords()
        + (s.file === '생성 실패' ? note('결과 파일을 만들지 못했습니다. 파일 없이 검토 경로와 오류를 알립니다.', 'red') : '')
        + (unknown ? note('발송 기록을 확인할 때까지 다시 보내지 않습니다.', 'yellow') : '')
        + note(step.fn) + issues(s);
    }
    case 'evidence':
      return title + context + `<h4>원문 근거</h4><div class="mail-text" id="evidence">${esc(workflow.sourceEvidence || s.body)}</div>`
        + confirmation + note(s.manual);
    case 'edit':
    case 'confirm':
      return title + context + `<section id="edit-form" class="workflow-block"><h4>영업 담당자의 확인 기록</h4>
        ${confirmed ? confirmation : note('아직 확인값을 저장하지 않았습니다. 표시된 질문과 원문을 대조합니다.')}</section>`
        + issues(s) + (nextView === 'revalidate' || nextPhase === 'revalidate' ? previewAction('재검증 장면 보기', 'verify', true) : '');
    case 'compare':
      return title + context + `<h4>이전 승인본과 새 후보 비교</h4><div class="split">
        <div><p class="screen-sub">기존 승인값</p><div class="field old">${esc(s.approvedOld || workflow.approvedVersions?.at(-1)?.value || '이전 승인값 없음')}</div></div>
        <div id="candidate"><p class="screen-sub">새 후보의 요구일자</p><div class="field changed">${esc(first?.due || '미확정')}</div></div></div>`
        + confirmation + issues(s) + approvals;
    case 'files':
    case 'file':
      return title + context + `<section id="file-status" class="workflow-block"><h4>결과 파일</h4>${metadata([
        ['분석 결과 버전', workflow.revisionId], ['파일이 참조하는 버전', workflow.fileRevisionId], ['분석 상태', s.execution],
        ['xlsx 파일 상태', s.file]
      ])}</section>` + note(step.fn, s.file === '생성 실패' ? 'red' : '');
    case 'split':
      return title + context + `<section id="split-requests" class="workflow-block"><h4>고객별 재접수 기록</h4>
        ${(workflow.splitRequests || []).map(request => metadata([['고객사', request.customer], ['새 메일', request.mailId],
          ['새 의뢰', request.requestId], ['참조 원건', request.sourceMailId]])).join('')}</section>`;
    case 'recovery':
    case 'recover':
      return title + context + `<section id="recovery-record" class="workflow-block"><h4>실패 단계와 복구</h4>${currentRecord}
        ${reasons('복구할 사유', workflow.ruleReasons)}</section>` + history + failures + (events.length ? notificationRecords() : '') + note(step.fn);
    case 'items':
      return title + context + table(s) + issues(s) + approvals;
    case 'approval': {
      const approved = s.items.length > 0 && s.items.every(item => item.approval === 'approved');
      const allowed = first?.color === 'green' && first.approval === 'pending' && nextPhase === 'approve';
      const canReject = first?.approval === 'pending' && nextPhase === 'reject';
      return title + context + table(s) + approvals + note(step.fn, approved ? 'green' : '')
        + (allowed || canReject ? previewAction(allowed ? '품목 승인 장면 보기' : '사유 반려 장면 보기', allowed ? 'approve' : 'reject', true) : '');
    }
    default:
      return title + context + `<div class="kv"><span>문의 유형</span><strong id="classification">${esc(s.classification)}</strong></div>`
        + list('추출 결과', workflow.analysisOutput) + issues(s) + (s.items.length ? table(s) : '') + approvals
        + (nextView === 'evidence' ? previewAction('원문 근거 보기', 'view-evidence', true) : '');
  }
};

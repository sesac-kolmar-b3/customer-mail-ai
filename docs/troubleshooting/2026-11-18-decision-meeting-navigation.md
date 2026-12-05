---
schema_version: 1
issue_id: 2026-11-18-e6157d2b
title: 회의 안건 링크가 검색과 회의록 도구를 가리는 문제
project_path: /Users/ilim/dev/kolmar/customer-mail-ai
component: 회의용 결정표
status: resolved
cause_status: confirmed
verification_status: passed
opened_at: 2026-11-18
updated_at: 2026-11-18
changed_paths:
  - docs/planning/decision-meeting.html
  - docs/planning/decisions.css
evidence_refs:
  - id: E1
    kind: test_result
    resolution: pending
    command: Aside REPL에서 D16 데스크톱 직접 열기 후 회의록 버튼 위치 측정
    excerpt: "toolbarY: -138.8125"
  - id: E2
    kind: test_result
    resolution: pending
    command: Aside REPL에서 D25 검색 후 주소에 남은 D16 링크 다시 누르기
    excerpt: "found: true, linked: true, clearedSearch: true, toolbar: 17.1875"
---

D16 직접 링크를 열면 브라우저가 문서 안의 동일 이름 앵커로 이동해 회의록 버튼을 화면 밖으로 밀어냈다. 스크립트의 스크롤 대상을 먼저 바꿨지만 데스크톱에서는 기본 앵커 이동이 남았다. [E1]

안건의 URL 식별자와 DOM 식별을 분리하고, 링크를 열면 회의 도구부터 표시하도록 했다. 목차는 검색창 밑의 목록만 스크롤한다. 검색으로 다른 안건이 열린 뒤 주소에 남아 있는 같은 링크를 다시 누르면 해시 변경 이벤트가 발생하지 않으므로, 이 경우는 링크 클릭에서 처리한다. D25 검색 후 D16 링크로 돌아왔고 회의록 버튼도 화면 안에 있었다. [E2]

사용자는 회의에서 쓸 결정표의 목적과 범위를 제시했다. UI 원인 분석과 수정, Aside 검증은 에이전트가 수행했다. 원본 도구 이벤트의 보관함 UID는 아직 연결하지 않았다.

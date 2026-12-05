---
schema_version: 1
issue_id: 2026-11-16-8668591a
title: Aside에서 로컬 상세기획 검증 연결
project_path: /Users/ilim/dev/kolmar/customer-mail-ai
component: 상세기획 HTML 브라우저 검증
status: mitigated
cause_status: confirmed
verification_status: passed
opened_at: 2026-11-16
updated_at: 2026-11-16
tags: [troubleshooting, aside, html]
related_issue_ids: []
changed_paths: []
git_ref_before: f5c1d3d0d1a8f3cad616a0c1d952ac2e393affcb
git_ref_after: null
evidence_refs:
  - id: E1
    kind: symptom
    source_kind: tool_result
    resolution: pending
    session_id: null
    message_uid: null
    command: aside repl
    excerpt: Aside daemon is not reachable — make sure Aside Browser is running, then retry.
  - id: E2
    kind: symptom
    source_kind: tool_result
    resolution: pending
    session_id: null
    message_uid: null
    command: openTab(file URL) / page.screenshot(프로젝트 절대 경로)
    excerpt: Cannot navigate to a file URL without local file access. / Path escapes the session directory
  - id: E3
    kind: verification
    source_kind: artifact
    resolution: linked
    source_path: /Users/ilim/.aside/u/0/sessions/2026-11-16_kdyFdB6WKEayuC6o/document-desktop-v1.png
    excerpt: Aside에서 localhost 상세기획 페이지를 렌더링한 첫 화면
---

# Aside 로컬 미리보기 연결

## 문제와 영향

상세기획을 Aside에서 확인하려 했으나 앱이 실행되지 않아 CLI가 연결되지 않았다. 앱 실행 후에도 file URL 탐색과 프로젝트 절대 경로로 스크린샷 저장은 해당 Aside 세션의 접근 범위에서 허용되지 않았다. 제품 HTML의 오류와 구분했다. [E1][E2]

## 시도와 판단

| 시도 | 관찰 | 결정 |
|---|---|---|
| `aside repl` | daemon 연결 실패 | `open -a Aside`로 앱 실행 후 재연결 |
| `aside repl help`, 열기 전 page 조사 | 직접 코드 모드의 help는 함수가 아니며 page도 아직 없음 | 대화형 REPL의 help 사용, 먼저 탭 생성 |
| 실패한 선언과 같은 const 이름 재사용 | 지속 REPL의 선언 충돌 | 새 이름 또는 재선언 가능한 var 사용 |
| 로컬 file URL 열기 | local file access 오류 | 권한 설정을 변경하지 않고 개발용 localhost 미리보기 사용 |
| 프로젝트 절대 경로로 screenshot 저장 | 세션 디렉터리 밖 경로 거절 | Aside 세션 내부 상대 파일명으로 저장 |
| localhost로 페이지 열기·evaluate·screenshot | 제목·19개 장·1440px 폭·가로 넘침 없음 확인 | 같은 경로로 화면·문서 기능 검증 진행 [E3] |

## 채택한 검증 경로

`python3 -m http.server 8765 --bind 127.0.0.1 --directory /Users/ilim/dev/kolmar/customer-mail-ai`로 이 저장소만 로컬에서 제공하고 Aside REPL의 `openTab`으로 접근한다. 스크린샷은 세션 디렉터리 안에 저장한다. 브라우저 권한이나 계정 설정은 바꾸지 않았다.

file URL 권한 문제를 직접 복구한 것은 아니므로 상태는 `mitigated`다. localhost 탐색·렌더링 검증 경로는 확인됐다. 원시 도구 메시지의 보관함 UID는 미연결 상태이며 위 짧은 관찰과 실제 스크린샷을 구분해 남긴다.

## 기여

사용자는 Aside 사용 원칙과 상세기획 작성을 요청했다. AI가 연결 오류를 관찰하고 로컬 서버·세션 상대 경로를 선택해 검증했다. 사용자에게 환경 복구를 수행했다고 귀속하지 않는다.

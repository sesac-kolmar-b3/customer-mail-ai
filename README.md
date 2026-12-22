# 고객 문의 메일 분석 AI 시제품

새싹 × 콜마홀딩스 기업연계 교육 프로젝트 · B팀 3조. 기업 공식 서비스 저장소가 아닙니다.

## 처음 참여한 팀원

**[팀원 협업 가이드: clone부터 이슈 선택·브랜치·커밋·PR·병합까지](docs/collaboration-guide.md)**

처음 한 번 하는 로그인·커밋 템플릿 설정과 매 작업의 명령어, 리뷰 요청, 이슈 자동 종료 확인을 순서대로 따라 할 수 있습니다.

AI와 작업한다면 **[AI 작업 시작 프롬프트](docs/ai-start-prompt.md)**의 요청 예시를 전달하세요. 저장소 파악·내 담당 이슈 추천과 특정 이슈 구현을 구분해 시작할 수 있습니다.

**[이슈 기반 개인별 상세 작업 지침](docs/planning/team-guides/index.html)**: [임익화](docs/planning/team-guides/im-ikhwa.html) · [이가영](docs/planning/team-guides/lee-gayeong.html) · [이주은](docs/planning/team-guides/lee-jueun.html). 각 이슈의 준비 입력·작업 순서·완료 기준·검증·인계를 담은 HTML입니다. clone한 폴더에서 브라우저로 열면 됩니다.

**[시나리오 자동 재생 데모](mockup/scenario-demo.html)**: 사례 버튼을 누르면 수신·고객 대조부터 분석·저장·신호등별 행동까지 화면과 설명이 단계별로 바뀝니다. 실제 발송과 API 호출은 없는 합성 시연입니다. [시연 정합성 보고서](docs/planning/scenario-demo-audit.md)에서 확인한 단계와 결과를 볼 수 있습니다.

## 기준과 일정

**[개발용 상세기획 HTML](docs/planning/detailed-spec.html)**: 신호등 판정, 색별 영업 알림, 품목별 보완·승인, 데이터 계약, 화면·권한·오류 처리와 인수 시험을 정의합니다. 본문 검색·구현 단계 필터·인쇄를 지원하며, 이번 구현·HTML 목업·운영 확장을 구분합니다.

**[고객 문의 메일 처리 순서도 · 원점 재검토안](docs/planning/decision-flow-reset.html)**: 의뢰 연결부터 품목별 승인까지, 보류 사유와 담당자의 다음 행동을 기준으로 그린 회의 초안입니다.

**[의사결정 순서도](docs/planning/decision-flow.html)** · **[회의용 결정표](docs/planning/decision-meeting.html)** · **[회의 전 정리표](docs/planning/meeting-alignment.md)**: 최신 시연의 기준과 32개 안건의 대안을 비교하고, 합의·보류·새 제안을 기록할 수 있습니다. 결정표는 현재 브라우저에 저장되며, 회의 기록을 내려받아 공유할 수 있습니다.

[Projects 보드](https://github.com/orgs/sesac-kolmar-b3/projects/1) · [Issues](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues) · [마일스톤](https://github.com/sesac-kolmar-b3/customer-mail-ai/milestones)

- **[10차 기획안 PDF](docs/planning/proposal-v10.pdf)** · **[편집용 PPTX](docs/planning/proposal-v10.pptx)**: 역할 재배분·담당별 마일스톤 반영, 기존 Archify와 범례 유지.
- [이전 9차 PDF](docs/planning/proposal-v9.pdf) · [이전 9차 PPTX](docs/planning/proposal-v9.pptx)
- [현재 역할 분담](docs/planning/role-allocation.md): 2026-11-14 재배분을 10차 기획안에 반영했습니다. 실제 진행 상태는 GitHub Assignees·Issues·Projects를 확인합니다.
- 중간발표: **2026-11-27**
- 평가·결과 정리: **2026-12-12**
- 최종 제출 계획: **2026-12-18**
- 모든 작업 날짜는 한국 시간(KST) 기준입니다.

## 범위

| 구분 | 이번 작업 |
|---|---|
| 실제 구현 | 메일 수신(Gmail IMAP)·첨부 처리, 승인 외부 API 분류·추출·3줄 요약, 결과 xlsx, 분석 직후 영업 담당자 자동 이메일 알림(세 색 모두), 영업 승인 후 담당자 전달·고객 회신 발송(SMTP·수신자 허용목록). 흐름도: [docs/workflow-diagram.md](docs/workflow-diagram.md) |
| HTML 목업 | 샘플 기반 조회·추가 확인값 입력·변경 비교·승인 후 화면 변화, 가상 역할별 화면 |
| 운영 확장 | 실제 로그인·권한 집행, 승인 API·DB·영속 이력, 상시 운영. 이번 과제 필수 일정에서 제외 |
| System 1 선택 검증 | 기본 과업 완성 후 같은 입력의 분류 품질·총비용·시간을 별도로 비교. 필수 산출물의 선행 조건이 아님 |

## 담당

| 담당자 | GitHub | 책임 |
|---|---|---|
| 이가영 | [@gayeong12](https://github.com/gayeong12) | 공통 데이터 형식·테스트 기준표, 공통/추출 프롬프트, 검증·xlsx 변환 코드, 평가·결과 보고서 |
| 이주은 | [@2047moon-dotcom](https://github.com/2047moon-dotcom) | 분류·요약 프롬프트, HTML 목업·역할별 화면·권한 설계표, 발표 자료·실행 문서·제출물 취합 |
| 임익화 | [@zxcv718](https://github.com/zxcv718) | 서버·n8n·LLM API, 메일 수신·첨부·알림, 전체 흐름 연결·실패 검증, 기업 협의·통합 시연 |

각 담당자는 자기 기능의 구현과 검증까지 맡습니다. 임익화는 서버·n8n·API 연결을 담당하고, 이가영과 이주은은 샘플 JSON으로 독립 개발한 결과를 전달합니다. 세부 인계·검토·프롬프트 작성자는 [역할 분담표](docs/planning/role-allocation.md)를 따릅니다.

팀원 계정을 실제 **Assignees**로 연결했습니다. 이슈와 Projects의 Assignees를 작업 책임자의 기준으로 사용합니다. 기존 사용자 지정 `담당자` 필드는 보조 정보이며 기본 보기에서는 숨깁니다. 이슈가 생성되거나 담당자가 지정됐다는 이유로 완료 처리하지 않습니다.

## 협업 방식

- Issues: 목적·작업 내용·완료 기준·담당·기한·선행 작업을 기록합니다.
- Projects: `할 일 → 진행 중 → 검토 중 → 완료`, 선택/운영 확장은 `보류`로 시작합니다.
- 작업 티켓의 결과 파일·실행 기록·PR 링크를 추가하고 검토자의 확인 뒤 완료합니다.
- 운영 확장에는 과제 마감일을 넣지 않습니다. System 1 날짜는 조건부 실험 목표입니다.
- [Issues](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues) · [마일스톤](https://github.com/sesac-kolmar-b3/customer-mail-ai/milestones)
- [백로그 기준표](docs/planning/backlog.md) · [보드 사용 안내](docs/planning/project-board.md) · [협업 규칙](CONTRIBUTING.md)
- [팀원 협업 가이드](docs/collaboration-guide.md): 처음 clone부터 PR 병합 후 동기화까지
- [이슈 양식 선택](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/new/choose) · [PR 양식](.github/pull_request_template.md) · [커밋 양식](.gitmessage)
- 커밋·PR 제목은 [Conventional Commits 규칙](CONTRIBUTING.md#커밋)을 따릅니다. 예: `feat(mockup): 추가 확인값 입력 화면을 제공한다`.
- 첫 clone 뒤 [커밋 템플릿 설정](CONTRIBUTING.md#커밋)을 한 번 실행합니다. 완료한 이슈는 PR 본문에 `Closes #<번호>`로 연결하면 `main` 병합 시 자동으로 닫힙니다.

## 폴더

- `app/`: **실제 시제품**(n8n 워크플로우·보조 서버·메일함 화면). 웹 데모 서버는 **2026-12-23에 운영을 종료**해 지금은 접속할 수 없고, main에 병합해도 자동 배포되지 않습니다. 실행·UI 작업 방법은 [app/README](app/README.md)
- `prompts/`: 분류·추출·요약 프롬프트
- `workflows/`: 자격증명을 제외한 워크플로우·실행 설명
- `mockup/`: HTML·JavaScript 목업과 샘플 데이터
- `data/synthetic/`: 합성 테스트 메일·첨부·기준표
- `results/`: 평가 결과·xlsx·실행 기록
- `docs/planning/`: 기획안·범위·티켓 기준

API key와 자격증명, 실제 고객 원문은 커밋하지 않습니다. 최종 테스트 20건은 아직 작성 완료를 의미하지 않으며 각 이슈의 검증 결과로 진행 상황을 확인합니다.

# 협업 규칙

처음 참여한다면 [팀원 협업 가이드](docs/collaboration-guide.md)의 clone부터 병합까지 순서를 먼저 따라갑니다.

## 작업 시작

1. 담당 티켓의 범위·완료 기준·선행 작업을 확인합니다.
2. Projects에서 실제 Assignees, 시작일, 마감일과 상태를 확인합니다.
3. 코드·프롬프트·워크플로우·목업 변경은 작업 브랜치에서 진행하고 이슈 번호를 PR에 연결합니다.

## 이슈 양식과 보드

[새 이슈](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/new/choose)에서 작업, 오류 제보, 개선·선택 검증 제안 중 하나를 고릅니다. 세 양식 모두 담당·검토자·범위·기한·완료 기준을 기록합니다.

- 브라우저 양식으로 만든 이슈는 작성자에게 보드 쓰기 권한이 있으면 팀 Projects에 추가됩니다. CLI/API로 만들 때는 Projects를 별도로 지정합니다.
- 본문의 담당자 선택은 실제 Assignees를 자동 지정하지 않습니다. 오른쪽 Assignees에도 같은 계정을 지정합니다.
- 범위·구간 라벨, Milestone과 보드의 범위·시작일·마감일은 직접 설정합니다. 양식의 답변이 이 필드에 자동 복사되지는 않습니다.
- System 1 선택 검증·운영 확장은 보류로 시작합니다. 운영 확장은 마감일을 미정으로 쓰고 보드 날짜는 비웁니다.
- 일반 사용자는 양식 선택을 기본 경로로 사용합니다. 저장소 쓰기 권한이 있는 팀원은 GitHub에서 빈 이슈도 만들 수 있습니다.

## 완료 기준

- 이슈의 확인 항목을 실제 결과와 대조합니다.
- 결과 파일·실행 기록 또는 PR 링크를 남깁니다.
- 다른 팀원이 검토하고 남은 문제를 기록합니다.
- 필수 4종 산출물과 운영 확장·선택 실험을 혼합하지 않습니다.

## 범위와 데이터

- HTML 목업의 승인 상태 변화는 실제 DB 저장이나 권한 집행을 뜻하지 않습니다.
- 개발용과 평가용 자료를 구분하고 같은 의뢰·답장은 같은 묶음으로 관리합니다.
- API key·자격증명·실제 고객 원문은 저장소에 올리지 않습니다.
- n8n 내보내기 파일은 자격증명과 민감한 실행 데이터를 확인한 후 올립니다.

## 담당 계정

- 이가영: @gayeong12
- 이주은: @2047moon-dotcom
- 임익화: @zxcv718

이슈의 실제 Assignees를 작업 책임자의 기준으로 사용합니다. 담당을 변경하면 이슈 본문의 담당 계정도 함께 갱신합니다. 검토자는 본문에서 계정으로 표시하며 담당 Assignee와 구분합니다. 새 이슈를 만들 때 본문에 계정을 적는 것과 별도로 Assignees도 지정합니다.

## 커밋

[Conventional Commits 1.0.0](https://www.conventionalcommits.org/ko/v1.0.0/) 형식을 사용합니다. 타입은 소문자, 설명은 짧은 한국어로 쓰고 범위(scope)는 필요할 때만 붙입니다.

```text
<type>(<scope>): <짧은 설명>

필요한 경우 변경 이유와 배경

필요한 경우 검증·관련 이슈 등의 꼬리말
```

| 타입 | 사용 시점 | 예시 |
|---|---|---|
| `feat` | 새 기능 | `feat(mockup): 추가 확인값 입력 화면을 제공한다` |
| `fix` | 오류 수정 | `fix(mail): 중복 메일의 알림 재발송을 막는다` |
| `docs` | 문서 | `docs: 새 팀원의 실행 절차를 안내한다` |
| `refactor` | 동작을 유지하는 구조 개선 | `refactor(extract): 공통 필드 검증을 분리한다` |
| `test` | 테스트 추가·수정 | `test: 첨부 누락 사례를 확인한다` |
| `chore` | 기타 설정·유지보수 | `chore: 커밋 템플릿을 정리한다` |
| `style` | 동작 변화 없는 코드 서식 | `style: 들여쓰기를 통일한다` |
| `perf` | 성능 개선 | `perf: 중복 파일 읽기를 줄인다` |
| `build` | 빌드·의존성 설정 | `build: 실행 의존성 버전을 고정한다` |
| `ci` | CI 설정 | `ci: 문서 링크 검사를 추가한다` |
| `revert` | 이전 변경 되돌림 | `revert: 요약 형식 변경을 되돌린다` |

위 목록은 팀에서 사용하는 타입입니다. `style`은 화면 기능이나 디자인 변경 전체를 뜻하지 않습니다. 범위는 `mail`, `extract`, `summary`, `mockup` 등 변경 영역을 짧게 표시합니다.

기존 사용 방식과 호환되지 않는 변경에는 `feat(extract)!: ...`처럼 `!`를 붙이거나 `BREAKING CHANGE: ...` 꼬리말을 씁니다. 영향과 전환 방법도 설명합니다. 본문과 꼬리말은 선택이며, 실제 검증을 남길 때 `Tested`, `Not-tested`, `Refs` 등을 사용합니다. AI 작성 서명은 추가하지 않습니다.

PR 제목과 Squash 병합 커밋 제목에도 같은 형식을 적용합니다. 기존 커밋 이력은 유지하고 앞으로 작성하는 커밋부터 적용합니다.

각자 저장소를 내려받은 뒤 한 번 설정합니다. Git의 로컬 설정은 push로 다른 사람에게 전달되지 않습니다.

```sh
git config --local commit.template "$(git rev-parse --show-toplevel)/.gitmessage"
git config --local --get commit.template
```

이후 `git commit`을 실행하면 [.gitmessage](.gitmessage)가 편집기에 열립니다. 주석은 제거되므로 실제 제목·본문을 작성합니다. `git commit -m`은 이 편집기 템플릿을 거치지 않습니다. 템플릿은 작성 보조이며 형식을 강제하는 hook은 아닙니다.

## 브랜치와 PR

1. 최신 `main`에서 `feat/<이슈번호>-<작업명>`, `fix/<이슈번호>-<작업명>`, `docs/<이슈번호>-<작업명>` 등 작업 브랜치를 만듭니다.
2. 변경을 커밋하고 브랜치를 push합니다.
3. base를 `main`으로 지정해 PR을 만들고 자동 표시되는 [PR 양식](.github/pull_request_template.md)을 채웁니다. CLI에서는 `gh pr create --template .github/pull_request_template.md`로 편집하거나 작성한 본문 파일을 `--body-file`로 전달합니다.
4. 이슈의 완료 기준을 모두 충족했다면 PR 본문에 `Closes #<이슈번호>`를 실제 번호로 바꿔 적습니다. 여러 이슈는 한 줄에 하나씩 씁니다. 일부 작업만 했다면 `Refs #<이슈번호>`로 연결합니다.
5. 다른 팀원을 Reviewers로 지정하고 검증 근거·남은 문제를 확인받습니다. 검토가 끝나면 병합하고 이슈와 Projects 상태를 확인합니다.

### 자동 종료 조건

- PR 본문의 종료 키워드가 연결한 이슈는 PR이 기본 브랜치 `main`에 **병합될 때** 자동으로 닫힙니다.
- PR을 병합하지 않고 닫거나 `Refs`만 쓰면 이슈는 자동 종료되지 않습니다. 다른 브랜치로 향하는 PR에서는 종료 키워드가 적용되지 않습니다.
- PR 병합과 이슈 종료에 따른 Projects 상태 변화는 보드의 기본 Workflow에서 관리합니다. `완료`로 바뀌었는지 확인합니다.
- 현재 보드에서 이슈 Status를 `완료`로 바꾸면 이슈도 닫힙니다. 검토를 마친 뒤 변경합니다. 다시 연 이슈의 보드 상태는 실제 진행 상황에 맞게 직접 확인합니다.
- 파일 변경이 없는 회의·협의·검증 티켓은 근거와 검토 결과를 남기고 직접 닫습니다. 모든 티켓에 PR이 필요한 것은 아닙니다.
- 이는 이슈 자동 종료 설정입니다. PR 자동 병합은 없습니다.

### main 보호·CI·자동 배포 (2026-12-05부터)

- **main에 직접 push할 수 없습니다.** 관리자도 PR로만 반영합니다. 강제 push·브랜치 삭제도 막혀 있습니다.
- **CI(`app`) 통과가 병합 조건입니다.** 모든 PR에서 [CI](.github/workflows/ci.yml)가 약 10초 동안 JS·화면 HTML·배포 스크립트 문법, `workflow.json` 동기화, `npm test`(테스트 메일 20건), `npm run ui` 실행을 검사합니다.
- **리뷰 승인은 강제하지 않습니다.** 다른 팀원 검토는 팀 운영 규칙으로 유지합니다.
- **병합하면 운영 서버에 반영됩니다.** EC2가 1분마다 main을 가져가 https://kolmar.dmssh.store 에 반영합니다. `app/public/` 등 화면 파일만 바뀌면 재시작 없이, 그 밖의 코드는 약 30초 재시작 후 반영됩니다. 잘못 병합했으면 Revert PR을 병합해 되돌립니다.
- `app/n8n/code/`를 고쳤으면 `SMTP_USER=x SMTP_PASS=x npm run build:workflow`로 `workflow.json`을 다시 만들어 함께 커밋합니다(CI가 확인).

GitHub 공식 안내: [PR과 이슈 연결](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue), [Projects 기본 자동화](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-built-in-automations).

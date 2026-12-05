# 팀원 협업 가이드

처음 참여하는 팀원이 **clone → 이슈 선택 → 브랜치 → 작업·커밋 → push → PR·리뷰 → 병합**까지 따라가는 안내입니다. 터미널 명령은 macOS 터미널 또는 Windows의 **Git Bash** 기준입니다. 화면에 표시되는 `$` 같은 프롬프트는 입력하지 않습니다.

[저장소](https://github.com/sesac-kolmar-b3/customer-mail-ai) · [내 열린 이슈](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues?q=is%3Aissue%20is%3Aopen%20assignee%3A%40me) · [Projects 보드](https://github.com/orgs/sesac-kolmar-b3/projects/1) · [협업 규칙](../CONTRIBUTING.md)

AI에게 작업을 맡긴다면 clone 후 [AI 작업 시작 프롬프트](ai-start-prompt.md)의 예시를 전달합니다. 처음에는 저장소 파악과 내 담당 이슈 추천을 요청하고, 진행할 이슈가 정해지면 번호와 함께 구현·PR 작성 등 원하는 종료 지점을 지정합니다.

## 1. 처음 한 번: 로그인하고 clone하기

조직 초대를 수락한 **본인 계정**으로 GitHub에 로그인하고 저장소가 열리는지 확인합니다. 비공개 저장소이므로 다른 계정으로 접속하면 보이지 않을 수 있습니다.

| 이름 | GitHub 계정 |
|---|---|
| 이가영 | @gayeong12 |
| 이주은 | @2047moon-dotcom |
| 임익화 | @zxcv718 |

터미널에서 도구가 있는지 확인합니다. 명령을 찾을 수 없다면 [Git 설치 안내](https://git-scm.com/downloads)와 [GitHub CLI 설치 안내](https://cli.github.com/)를 따라 설치한 뒤 터미널을 다시 엽니다.

```sh
git --version
gh --version
```

GitHub CLI에 로그인하고 Git에서도 이 인증을 사용하도록 설정합니다. 브라우저가 열리면 본인 계정을 확인하고 터미널에 나온 기기 코드를 입력합니다. 브라우저 로그인과 CLI 로그인은 별개입니다.

```sh
gh auth login --hostname github.com --git-protocol https --web
gh auth setup-git --hostname github.com
gh auth status
```

프로젝트를 보관할 폴더에서 실행합니다. 이미 clone했다면 같은 폴더를 다시 만들지 말고 기존 `customer-mail-ai` 폴더로 이동합니다.

```sh
git clone https://github.com/sesac-kolmar-b3/customer-mail-ai.git
cd customer-mail-ai
git remote -v
```

확인 결과: 현재 폴더가 `customer-mail-ai`이고 `origin`이 위 팀 저장소를 가리킵니다. **이후 모든 Git 명령은 이 폴더 안에서 실행합니다.**

## 2. 처음 한 번: 내 이름과 커밋 템플릿 설정하기

아래 이름·이메일을 **본인 값으로 바꾼 뒤** 실행합니다. 이메일은 GitHub 계정에 등록된 주소나 [이메일 설정](https://github.com/settings/emails)에 표시되는 본인의 `noreply` 주소를 사용합니다. 다른 팀원의 값을 복사하지 않습니다.

```sh
git config --local user.name "본인 이름"
git config --local user.email "본인의 GitHub 등록 이메일"
git config --local commit.template "$(git rev-parse --show-toplevel)/.gitmessage"
git config --local --get user.name
git config --local --get user.email
git config --local --get commit.template
```

확인 결과: 본인 이름·이메일과 이 저장소의 `.gitmessage` 경로가 출력됩니다. 이 설정은 각 PC의 저장소에만 적용되므로 팀원마다 한 번씩 해야 합니다.

## 3. 매 작업 시작: 내 이슈 선택하기

1. [내 열린 이슈](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues?q=is%3Aissue%20is%3Aopen%20assignee%3A%40me)에서 진행할 작업 하나를 엽니다. 이미 배정된 이슈가 있으면 중복 생성하지 않습니다.
2. 이슈 번호, 목적, 완료 기준, 마감일, 선행 작업을 읽습니다. 선행 작업이 끝나지 않았다면 담당자와 결과 전달 시점을 맞춥니다.
3. 오른쪽 **Assignees**가 본인인지 확인합니다. 본문에 이름만 적는 것으로는 담당자가 지정되지 않습니다.
4. [보드](https://github.com/orgs/sesac-kolmar-b3/projects/1)에서 해당 이슈의 범위·시작일·마감일을 확인하고, 실제 착수할 때 `진행 중`으로 바꿉니다.

기존 이슈에 없는 작업은 [이슈 양식](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/new/choose)에서 작업·오류·개선 제안 중 하나로 등록합니다. 담당자·검토자·완료 기준·기한을 쓰고, 실제 Assignees와 범위·구간 라벨, Milestone, 보드 필드를 별도로 지정합니다. 양식의 답변이 이 필드들에 자동 복사되지는 않습니다.

중간발표는 **2026-11-27 (KST)**입니다. System 1은 기본 과업 이후의 선택 검증, 운영 확장은 이번 과제 필수 일정 밖의 작업입니다. 두 범위는 `보류`로 시작하며 운영 확장의 날짜는 비워 둡니다. 자세한 구분은 [보드 안내](planning/project-board.md)를 따릅니다.

## 4. 최신 main에서 작업 브랜치 만들기

먼저 현재 상태를 확인합니다.

```sh
git status --short
```

아무것도 출력되지 않으면 다음 단계로 갑니다. 파일 목록이 나오면 이전 작업이 남아 있는 상태입니다. 해당 작업 브랜치에서 변경을 확인하고 필요한 커밋을 마친 뒤 전환합니다.

```sh
git switch main
git pull --ff-only
```

브랜치 이름은 `종류/이슈번호-짧은-작업명`으로 만듭니다. `feat`는 구현, `fix`는 오류 수정, `docs`는 문서입니다. 아래 **123은 설명용 번호**이므로 선택한 이슈 번호와 작업명으로 바꿉니다.

```sh
git switch -c feat/123-mail-summary
git branch --show-current
```

확인 결과: 마지막 명령에 새 작업 브랜치 이름이 나옵니다. 이 브랜치에서 파일을 수정합니다. 같은 작업의 수정은 같은 브랜치에서 계속하고, 다음 이슈는 병합 후 최신 `main`에서 새 브랜치를 만듭니다.

## 5. 작업을 확인하고 커밋하기

이슈의 완료 기준에 따라 결과를 확인합니다. 예를 들어 분류·요약 작업은 합성 입력과 실제 출력, 목업은 입력·수정·승인 화면 변화를 확인하고 결과를 기록합니다. 실제 시제품(`app/`)을 고쳤다면 `cd app && npm test`(파이프라인)와 `npm run ui`(화면, http://localhost:3000)로 확인합니다. 화면 작업은 n8n·API 키·`npm install` 없이 `npm run ui`만으로 됩니다([app/README](../app/README.md)). PR을 만들면 같은 검사를 CI가 자동으로 다시 실행합니다. 그 밖의 작업은 담당 작업에 맞는 실행 방법과 결과를 PR에 씁니다.

```sh
git status --short
git diff
git diff --check
```

`git diff`는 이미 추적 중인 파일의 변경을 보여 줍니다. 새 파일도 편집기에서 직접 확인합니다. API key·자격증명·실제 고객 원문은 올리지 않습니다. `.gitignore`만으로 파일 내용의 민감 정보까지 걸러지지는 않습니다.

작업에 포함할 파일만 선택합니다. 아래 경로는 **실제로 수정한 파일 경로로 바꿉니다.** 파일이 여러 개면 공백으로 구분합니다.

```sh
git add -- "실제로/수정한/파일"
git diff --cached
git diff --cached --check
git commit
```

`git diff --cached`에 나온 내용이 이번 커밋에 들어갑니다. `git commit`으로 열린 편집기에는 커밋 템플릿의 주석이 보입니다. 맨 위에 **`type(scope): 짧은 설명`** 형식으로 쓰고, 필요한 변경 이유·검증 기록을 덧붙여 저장하고 닫습니다. `scope`는 생략할 수 있습니다. [타입별 기준](../CONTRIBUTING.md#커밋)을 참고하고 아래 검증 내용은 실제 수행한 결과로 바꿉니다.

```text
feat(mockup): 추가 확인값의 반영 여부를 보여준다

수정 전후 요약을 비교해 확인값이 누락되는 위치를 찾을 수 있게 한다.

Tested: 합성 입력 3건에서 수정 전후 요약 비교
Not-tested: 실제 고객 데이터
```

Vim이 열렸다면 `i` → 내용 작성 → `Esc` → `:wq` → Enter 순서로 저장합니다. Nano라면 `Ctrl+O` → Enter → `Ctrl+X`입니다. 주석만 남겨 두면 커밋이 만들어지지 않습니다. `git commit -m`은 편집기 템플릿을 거치지 않습니다.

```sh
git log -1 --oneline
git status --short
```

확인 결과: 새 커밋이 보입니다. 상태에 남아 있는 파일이 있다면 빠뜨린 작업인지, 이번 커밋과 무관한 파일인지 확인합니다. **커밋만으로는 GitHub에 올라가지 않습니다.**

## 6. push하고 PR 만들기

현재 작업 브랜치를 GitHub에 올립니다.

```sh
git push -u origin HEAD
```

[저장소](https://github.com/sesac-kolmar-b3/customer-mail-ai)에서 **Compare & pull request**를 누릅니다. 배너가 없으면 **Pull requests → New pull request**에서 아래 값을 고릅니다.

| 항목 | 값 |
|---|---|
| base | `main` |
| compare | 방금 push한 본인의 작업 브랜치 |
| 제목 | `type(scope): 짧은 설명` — 예: `feat(mockup): 추가 확인값 입력 화면을 제공한다` |
| 본문 | 자동으로 표시되는 PR 템플릿의 변경 이유·범위·검증 결과 |
| Assignees | 작업한 본인 |
| Reviewers | 검토할 다른 팀원 |

이슈 완료 기준을 **전부 충족한 경우**에는 PR 본문의 `관련 이슈` 아래에 종료 키워드를 넣습니다. 아래 번호도 자신의 이슈 번호로 바꿉니다. HTML 주석 `<!-- ... -->` 밖의 본문에 적습니다.

```text
Closes #123
```

일부 작업만 끝낸 PR이면 `Refs #123`으로 연결하고 남은 일을 적습니다. 이 경우 이슈는 자동 종료되지 않습니다. 여러 이슈를 완료했다면 각각 `Closes #번호`를 한 줄씩 씁니다. 관련 없는 이슈를 넣지 않습니다. [GitHub의 종료 키워드 안내](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue)를 참고할 수 있습니다.

아직 작업 중이면 Draft PR로 만들고, 검토를 받을 준비가 되면 **Ready for review**로 바꿉니다. 검토 요청 시 본문에 계정을 쓰는 것과 별도로 오른쪽 **Reviewers**에서 지정합니다. 이슈 본문에 PR 링크·검증 결과를 남기고 보드 상태를 `검토 중`으로 바꿉니다. PR 연결 자동화가 `진행 중`으로 바꿀 수 있으므로 연결 후 확인합니다.

CLI로 PR을 만들고 싶다면 현재 작업 브랜치에서 다음 명령을 실행하고 제목·본문·제출 질문을 채웁니다. 리뷰어는 생성 후 화면에서 지정해도 됩니다.

```sh
gh pr create --base main --template .github/pull_request_template.md
```

## 7. 리뷰하고 수정하기

검토자는 PR의 **Files changed**와 연결 이슈를 함께 봅니다. 완료 기준을 충족하는지, 실제 구현·목업 범위를 지켰는지, 검증 근거와 남은 문제가 적혀 있는지 확인합니다. **Review changes**에서 수정이 필요하면 **Request changes**, 확인이 끝났으면 **Approve**를 남깁니다.

작성자는 같은 작업 브랜치에서 피드백을 수정하고 다시 커밋·push합니다. 파일 경로는 실제 값으로 바꿉니다.

```sh
git add -- "실제로/수정한/파일"
git diff --cached
git diff --cached --check
git commit
git push
```

기존 PR에 새 커밋이 추가되므로 같은 작업의 PR을 다시 만들 필요가 없습니다. 검증을 다시 수행하고 PR 결과를 갱신한 뒤 검토자에게 재확인을 요청합니다. 검토 전에는 보드를 `완료`로 옮기지 않습니다.

## 8. 병합하고 자동 종료 확인하기

다른 팀원의 확인이 끝나면 작성자 또는 검토자가 병합합니다. `main`은 보호돼 있어 직접 push가 거절되고, **CI(`app`)가 통과해야 병합 버튼이 열립니다.** 리뷰 승인은 강제하지 않으며 팀 운영 규칙으로 유지합니다.

> **병합 = 운영 반영.** 병합하면 1분 안에 EC2가 main을 가져가 https://kolmar.dmssh.store 에 반영합니다(화면 파일만 바뀌면 재시작 없음, 코드 변경은 약 30초 재시작). 잘못 병합했다면 PR 화면의 **Revert**로 되돌리는 PR을 만들어 병합합니다.

1. base가 `main`인지, 최신 수정까지 검토됐는지, 연결 이슈 번호가 맞는지 확인합니다. 표시되는 검사 실패나 충돌이 있으면 먼저 해결합니다.
2. 병합 버튼의 메뉴에서 **Squash and merge**를 선택합니다. 이 가이드에서는 한 이슈의 작업을 한 커밋으로 모으는 방식을 사용합니다.
3. 병합 커밋의 제목도 `type(scope): 짧은 설명` 형식인지 확인하고 변경 이유·검증 기록을 필요한 만큼 본문에 남긴 뒤 **Confirm squash and merge**를 누릅니다. [GitHub 병합 안내](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/merging-a-pull-request)
4. PR이 **Merged**인지, `Closes`로 연결한 이슈가 **Closed**인지 확인합니다. 보드의 해당 이슈도 `완료`인지 확인합니다. PR 자체를 보드에 추가했다면 그 항목도 확인합니다.
5. 해당 브랜치에서 이어갈 작업과 다른 열린 PR이 없다면 **Delete branch**로 원격 작업 브랜치를 정리합니다.

**자동으로 되는 것은 이슈 종료이며, PR 병합은 사람이 실행합니다.** PR을 병합 없이 **Close pull request**로 닫으면 변경이 main에 들어가지 않고 연결 이슈도 자동 종료되지 않습니다. `Refs`만 쓴 경우와 base가 main이 아닌 경우도 자동 종료 대상이 아닙니다.

현재 보드는 이슈 상태를 `완료`로 바꾸면 이슈도 닫습니다. 따라서 자동 종료 확인을 위해 미리 `완료`로 옮길 필요가 없습니다. 이 흐름은 [검증 이슈 #30](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/30)과 [병합 PR #31](https://github.com/sesac-kolmar-b3/customer-mail-ai/pull/31)에서 확인했습니다.

파일 변경이 없는 협의·회의·발표 작업은 PR 없이 결과와 검토 기록을 이슈에 남긴 뒤 직접 닫습니다.

## 9. 병합 후 내 PC 동기화하기

먼저 `git status --short`로 남은 변경이 없는지 확인한 뒤 실행합니다.

```sh
git switch main
git pull --ff-only
git fetch --prune
git status --short --branch
```

확인 결과: `main`이 최신 상태이고 미커밋 변경이 없습니다. 다음 작업은 3단계에서 새 이슈를 선택하고 4단계에서 새 브랜치를 만듭니다. Squash 병합한 기존 브랜치를 계속 재사용하지 않습니다. 로컬의 이전 브랜치를 남겨 두어도 작업에는 지장이 없습니다.

## 자주 막히는 지점

| 상황 | 확인과 조치 |
|---|---|
| clone이 `Repository not found` 또는 권한 오류로 실패 | 조직 초대 수락 여부와 `gh auth status`의 계정을 확인합니다. 본인 계정으로 다시 로그인하고 `gh auth setup-git --hostname github.com`을 실행합니다. |
| commit에서 이름·이메일을 요구 | 2단계의 `user.name`, `user.email`을 본인 값으로 설정합니다. |
| 커밋 템플릿이 안 보임 | `git config --local --get commit.template`으로 현재 clone 경로를 확인하고 2단계 명령을 다시 실행합니다. `git commit -m` 대신 `git commit`을 사용합니다. |
| `nothing to commit` | 저장·변경된 파일이 있는지와 `git add` 여부를 확인합니다. 이미 커밋했다면 push 단계로 갑니다. |
| main에서 `git pull --ff-only`가 실패 | 로컬 main과 원격 main이 갈라졌을 수 있습니다. 오류와 `git status`, `git log -5 --oneline`을 공유하고 팀원과 확인합니다. 변경을 지우거나 강제로 덮어쓰지 않습니다. |
| 작업 브랜치 push가 거절됨 | 다른 사람이 같은 브랜치를 수정했는지 확인합니다. 같은 브랜치 담당자와 먼저 맞추고 force push하지 않습니다. |
| PR에서 main과 충돌 표시 | 작업 브랜치에서 미커밋 변경을 정리한 뒤 `git fetch origin`, `git merge origin/main`을 실행합니다. 충돌 파일을 함께 수정·검증하고 `git add` → `git commit` → `git push`합니다. 해결을 중단하려면 merge 진행 중에 `git merge --abort`를 실행합니다. |
| 병합했는데 이슈가 열려 있음 | PR의 base가 main인지, 본문에 올바른 `Closes #번호`가 있는지 확인합니다. 완료 기준이 충족됐다는 근거를 확인한 뒤 수동 종료하고 보드도 확인합니다. |
| main에 push가 거절됨 (`protected branch`) | 정상입니다. main은 PR로만 반영합니다. 작업 브랜치를 만들어 커밋을 옮긴 뒤(`git switch -c 종류/번호-작업명`) push하고 PR을 만듭니다. |
| PR의 CI(`app`)가 빨간 X | PR의 **Checks** 탭에서 실패한 단계를 엽니다. `workflow.json이 n8n/code와 맞는지`가 실패했다면 `cd app && SMTP_USER=x SMTP_PASS=x npm run build:workflow` 후 커밋·push합니다. 나머지는 로그의 파일·줄을 고치고 `npm test`·`npm run ui`로 확인합니다. |
| 이슈를 다시 열었는데 보드는 완료 | 실제 진행 상황에 맞게 보드를 `할 일` 또는 `진행 중`으로 직접 바꿉니다. |

명령의 인증 동작은 [GitHub CLI 로그인 안내](https://cli.github.com/manual/gh_auth_login)와 [Git 인증 연결 안내](https://cli.github.com/manual/gh_auth_setup-git)를 기준으로 작성했습니다. 팀의 세부 기준은 [협업 규칙](../CONTRIBUTING.md), [보드 안내](planning/project-board.md), [9차 기획안](planning/proposal-v9.pdf)을 참고합니다.

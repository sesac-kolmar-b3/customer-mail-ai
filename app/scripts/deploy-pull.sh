#!/bin/sh
# EC2 자동 배포: cron이 1분마다 실행한다. 팀 저장소 main의 app/이 바뀌면 ~/kolma-n8n에 반영한다.
#   public/·test_live/·fixtures/·README만 바뀜 → 파일만 교체 (서버가 요청마다 HTML을 다시 읽음, 재시작 없음)
#   그 밖(n8n/·server/·scripts/ 등)          → 워크플로우를 다시 불러오고 컨테이너 재시작
# 설치: crontab -e → * * * * * $HOME/kolma-n8n/scripts/deploy-pull.sh >> $HOME/kolma-deploy.log 2>&1
#   저장소 안(~/customer-mail-ai/app)이 아니라 배포된 사본을 실행한다. 저장소는 매번 reset되지만 사본은 rsync가 파일을 바꿔치기해 실행 중에도 안전하다.
set -eu
REPO="$HOME/customer-mail-ai"
APP="$HOME/kolma-n8n"
exec 9>/tmp/kolma-deploy.lock
flock -n 9 || exit 0 # 이전 배포가 아직 진행 중이면 이번 회차는 건너뜀

# 알림 메일 링크(웹 메일함·첨부·운영 알림)의 운영 기본 주소를 배포본 폴더의 .env.defaults에 둔다 (컨테이너에서 /app/.env.defaults).
# .env는 건드리지 않는다. 우선순위는 실제 환경변수 > .env > .env.defaults (server/env.js). 매 회차 확인해 다를 때만 쓴다.
# 보조 서버는 시작할 때 읽으므로 다음 재시작(코드 배포)부터 적용된다
DEFAULTS="PUBLIC_BASE_URL=https://kolmar.dmssh.store"
[ "$(cat "$APP/.env.defaults" 2>/dev/null)" = "$DEFAULTS" ] || printf '%s\n' "$DEFAULTS" > "$APP/.env.defaults"

cd "$REPO"
git fetch -q origin main
OLD=$(git rev-parse --short HEAD)
NEW=$(git rev-parse --short origin/main)
[ "$OLD" = "$NEW" ] && exit 0
CHANGED=$(git diff --name-only "$OLD" "$NEW" -- app/)
git reset -q --hard origin/main
[ -z "$CHANGED" ] && exit 0
echo "$(date '+%F %T') 배포 $OLD → $NEW"

# 서버에만 있는 비밀값·실행 데이터·의존성은 건드리지 않는다 (제외 항목은 --delete 대상도 아님)
rsync -a --delete --exclude .env --exclude .env.defaults --exclude .n8n-data/ --exclude node_modules/ --exclude output/ \
  --exclude '*.bak-*' --exclude .omc/ "$REPO/app/" "$APP/"

CODE=$(echo "$CHANGED" | grep -vE '^app/(public/|test_live/|fixtures/|README\.md$)' || true)
if [ -z "$CODE" ]; then
  echo "  화면 파일만 변경 → 파일 교체로 완료"
  exit 0
fi

CMD="npm run setup --silent"
echo "$CHANGED" | grep -qE '^app/package(-lock)?\.json$' && CMD="npm install --no-audit --no-fund && $CMD"
echo "  코드 변경 → 재시작 ($CMD)"
docker stop kolma-n8n >/dev/null
trap 'docker start kolma-n8n >/dev/null' EXIT # 설정이 실패해도 컨테이너는 다시 켠다
docker run --rm --name kolma-n8n-setup --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$APP:/app" -w /app node:24-bookworm-slim sh -ec "$CMD" 2>&1 | grep -E "준비 완료|rror" || true
echo "  완료"

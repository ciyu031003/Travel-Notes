#!/usr/bin/env bash
# 行程生命周期 cron（V3）：每 5 分钟推进「出发 → 进行中」并发送到期提醒。
# 部署：在服务器 crontab 里加一行（见 scripts/crontab.travel-notes）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

: "${TRIP_CRON_SECRET:?TRIP_CRON_SECRET 未配置}"
SITE="${TRIP_CRON_BASE_URL:-https://travel-notes.yuanabd.cn}"

curl -fsS -X POST \
  -H "x-trip-secret: ${TRIP_CRON_SECRET}" \
  "${SITE}/api/internal/trip-lifecycle"
echo

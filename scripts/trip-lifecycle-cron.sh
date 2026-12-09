#!/usr/bin/env bash
# 行程生命周期 cron（V3）：每 5 分钟推进「出发 → 进行中」并发送到期提醒。
# 部署：在服务器 crontab 里加一行（见 scripts/crontab.travel-notes）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# 只读取需要的两个键，不 source 整个 .env：
# .env 里的 APP_CHANGELOG 等值含空格/中文，source 会被当成命令（2026-12-09 实踩）。
read_env() {
  local key="$1"
  [[ -f .env ]] || return 0
  grep -m1 "^${key}=" .env 2>/dev/null | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true
}

TRIP_CRON_SECRET="${TRIP_CRON_SECRET:-$(read_env TRIP_CRON_SECRET)}"
TRIP_CRON_BASE_URL="${TRIP_CRON_BASE_URL:-$(read_env TRIP_CRON_BASE_URL)}"
: "${TRIP_CRON_SECRET:?TRIP_CRON_SECRET 未配置}"
SITE="${TRIP_CRON_BASE_URL:-https://travel-notes.yuanabd.cn}"

curl -fsS -X POST \
  -H "x-trip-secret: ${TRIP_CRON_SECRET}" \
  "${SITE}/api/internal/trip-lifecycle"
echo

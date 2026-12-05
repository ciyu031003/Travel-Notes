#!/usr/bin/env bash
# 服务器端重建 app 镜像（在 /home/ubuntu/travel-notes 执行）
# ============================================================================
# 背景：早先的临时脚本把 NEXT_PUBLIC_AMAP_SECURITY_CODE 硬编码成空串，
# 每次重建都会把安全密钥从 .env 里抹掉 → 客户端 JS 服务（DistrictSearch 等）报 SCODE 错误，
# 且很难从版本号上看出差异。现在改成：**只补缺失项，绝不覆盖已有值**。
set -euo pipefail
cd "$(dirname "$0")/.."

cp .env ".env.bak-build-$(date +%Y%m%d-%H%M%S)"

ensure_env() {
  local key="$1"
  local value="$2"
  if grep -q "^${key}=" .env; then
    local current
    current=$(grep "^${key}=" .env | head -1 | cut -d= -f2-)
    if [ -z "$current" ] && [ -n "$value" ]; then
      sed -i "s|^${key}=.*|${key}=${value}|" .env
      echo "[env] ${key} 为空，已补默认值"
    fi
  else
    printf '\n%s=%s\n' "$key" "$value" >> .env
    echo "[env] ${key} 缺失，已追加默认值"
  fi
}

# 只在缺省/为空时补；已有值（含安全密钥）保持不动
ensure_env NEXT_PUBLIC_AMAP_JS_KEY '2151ebbb827e4434793aee4bfedf1d6e'
ensure_env AMAP_WEB_KEY 'c8d3fe404f6cceb6c558315aecd2e19d'
ensure_env AMAP_MAP_ENABLED '1'

echo '[1/2] clean source'
rm -rf app components lib hooks data utils prisma scripts tests
rm -rf realtime/lib realtime/scripts realtime/test realtime/server.mjs realtime/package.json realtime/package-lock.json realtime/Dockerfile realtime/.dockerignore realtime/README.md 2>/dev/null || true
echo '[2/2] extract + build'
tar -xf /tmp/web-deploy.tar
sudo docker compose build app 2>&1 | tail -3
echo 'build done'

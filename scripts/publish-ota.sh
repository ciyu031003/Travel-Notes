#!/usr/bin/env bash
# ==============================================================================
# 生产（服务器侧）OTA 发布：APK 落下载目录 + 更新 .env 版本信息 + 重启 app
#
# 用法：
#   bash scripts/publish-ota.sh <version> <buildNumber> <apk路径> "<changelog>"
# 例：
#   bash scripts/publish-ota.sh 1.30.24 88 /tmp/tiantu-1.30.24-b88.apk \
#     "1.30.24：旅行相册像素/银河布局与档案修复"
#
# 约定（本轮踩坑固化）：
#   · 同时写带版本号的 APK 与 tiantu.apk（客户端下载地址固定指向后者）；
#   · .env 先备份 .env.bak-<时间戳>，再用 python3 逐键替换（服务器 .env 里还有数据库口令）；
#   · SHA256 / SIZE 由脚本按实际文件计算，不手填；
#   · 只 force-recreate app，不动 realtime / 数据库。
# ==============================================================================
set -euo pipefail

VERSION=${1:?用法: publish-ota.sh <version> <build> <apk> "<changelog>"}
BUILD=${2:?缺少 buildNumber}
SRC=${3:?缺少 APK 路径}
CHANGELOG=${4:-}

APP_DIR=${APP_DIR:-/home/ubuntu/travel-notes}
ENV="$APP_DIR/.env"
DL=${DL:-/var/www/travel-notes-downloads}
STAMP=$(date +%Y%m%d)
NAME="tiantu-${STAMP}-v${VERSION}-b${BUILD}.apk"

echo "==> [0/4] 预检"
[ -f "$SRC" ] || { echo "错误：找不到 APK $SRC"; exit 1; }
[ -f "$ENV" ] || { echo "错误：找不到 $ENV"; exit 1; }
sudo mkdir -p "$DL"

echo "==> [1/4] 落盘 $NAME"
sudo install -m 644 -o root -g root "$SRC" "$DL/$NAME"
sudo cp "$DL/$NAME" "$DL/tiantu.apk"
SHA=$(sha256sum "$DL/$NAME" | awk '{print $1}')
SIZE=$(stat -c %s "$DL/$NAME")
echo "  sha256=$SHA size=$SIZE"

echo "==> [2/4] 更新 .env（先备份）"
cp "$ENV" "$ENV.bak-$(date +%Y%m%d-%H%M%S)"
python3 - "$ENV" "$VERSION" "$BUILD" "$SHA" "$SIZE" "$CHANGELOG" <<'PY'
import sys
env, version, build, sha, size, changelog = sys.argv[1:7]
keys = {
    'APP_VERSION': version,
    'APP_BUILD_NUMBER': build,
    'APP_APK_SHA256': sha,
    'APP_APK_SIZE': size,
    'APP_CHANGELOG': changelog,
}
with open(env, encoding='utf-8') as f:
    lines = f.read().splitlines()
out, seen = [], set()
for line in lines:
    if '=' in line and not line.lstrip().startswith('#'):
        k = line.split('=', 1)[0]
        if k in keys:
            out.append(k + '=' + keys[k])
            seen.add(k)
            continue
    out.append(line)
for k, v in keys.items():
    if k not in seen:
        out.append(k + '=' + v)
with open(env, 'w', encoding='utf-8') as f:
    f.write('\n'.join(out) + '\n')
print('  env updated')
PY

echo "==> [3/4] 重启 app（force-recreate 才会读到新 .env）"
cd "$APP_DIR"
sudo docker compose up -d --force-recreate app >/dev/null 2>&1

echo "==> [4/4] 校验"
for i in $(seq 1 60); do
  if curl -fsS -o /dev/null http://127.0.0.1:${APP_PORT:-3000}/api/version; then
    echo "  healthy after ${i}s"; break
  fi
  sleep 2
done
curl -fsS http://127.0.0.1:${APP_PORT:-3000}/api/version | head -c 240; echo
echo "==> 完成（客户端下次启动即可收到更新提示）"

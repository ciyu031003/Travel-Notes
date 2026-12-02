#!/usr/bin/env bash
# ==============================================================================
# 生产（服务器侧）发布 web 包：clean-extract + 重建 app + 健康检查
#
# 背景（2026-12-02 · 1.30.19–1.30.23 踩坑固化）：
#   · 覆盖式解包**不会删除**源码里已删的文件 —— 残留的旧文件会让 tsc 直接报错
#     （1.30.22 首次构建就因此失败）。所以解包前必须先删源码目录。
#   · 部署包必须包含 tests/（镜像构建会跑 typecheck + lint + test 门禁）。
#   · 迁移里手写的表名必须用 Prisma 的 PascalCase（Moment / MomentComment / Space）：
#     MySQL on Linux 区分大小写，小写会 P3009 让容器重启循环。
#
# 用法（在服务器上执行，包已上传到 /tmp）：
#   bash scripts/deploy-web.sh                      # 默认 /tmp/web-deploy.tar
#   bash scripts/deploy-web.sh /tmp/web-deploy.tar  # 指定包
#   SKIP_REALTIME=1 bash scripts/deploy-web.sh      # 只更新 app，不动 realtime
# ==============================================================================
set -euo pipefail

APP_DIR=${APP_DIR:-/home/ubuntu/travel-notes}
TARBALL=${1:-/tmp/web-deploy.tar}
SKIP_REALTIME=${SKIP_REALTIME:-0}

cd "$APP_DIR"
echo "==> [0/5] 预检：$TARBALL"
[ -f "$TARBALL" ] || { echo "错误：找不到部署包 $TARBALL"; exit 1; }
tar -tf "$TARBALL" >/dev/null || { echo "错误：部署包不是合法 tar"; exit 1; }
tar -tf "$TARBALL" | grep -qxE 'tests|tests/.*' || echo "  警告：包里似乎没有 tests/（镜像构建门禁可能失败）"

echo "==> [1/5] 清理源码目录（删除必须能传播，否则 tsc 会读到残留文件）"
rm -rf app components lib hooks data utils prisma scripts tests
if [ "$SKIP_REALTIME" != "1" ]; then
  rm -rf realtime/lib realtime/scripts realtime/test realtime/server.mjs \
         realtime/package.json realtime/package-lock.json realtime/Dockerfile \
         realtime/.dockerignore realtime/README.md 2>/dev/null || true
fi

echo "==> [2/5] 解包"
tar -xf "$TARBALL"

echo "==> [3/5] 构建 app（Dockerfile 内跑 typecheck + lint + test）"
sudo docker compose build app 2>&1 | tail -5
if [ "$SKIP_REALTIME" != "1" ]; then
  sudo docker compose build realtime 2>&1 | tail -3
fi

echo "==> [4/5] 启动（app entrypoint 会自动 prisma migrate deploy）"
if [ "$SKIP_REALTIME" = "1" ]; then
  sudo docker compose up -d app 2>&1 | tail -2
else
  sudo docker compose up -d app realtime 2>&1 | tail -3
fi

echo "==> [5/5] 健康检查"
for i in $(seq 1 120); do
  if curl -fsS -o /dev/null http://127.0.0.1:${APP_PORT:-3000}/api/version; then
    echo "  app healthy after ${i}s"; break
  fi
  sleep 2
done
curl -fsS http://127.0.0.1:${APP_PORT:-3000}/api/version | head -c 200; echo
if [ "$SKIP_REALTIME" != "1" ]; then
  curl -s http://127.0.0.1:1234/health | head -c 120; echo
fi
sudo docker ps --format '{{.Names}} {{.Status}}' | grep -E 'travel-notes-(app|realtime)' || true
echo "==> 完成"

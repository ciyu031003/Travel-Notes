#!/usr/bin/env bash
# 服务器端构建包装器：让构建**脱离 SSH 会话**运行，避免「连接被重置」被误判成构建失败
# ============================================================================
# 背景：直接用 `ssh ... 'bash /tmp/build-web-*.sh'` 时，构建本身可能已经成功，
# 但外层 SSH 会话在尾部被重置 → 本地包装任务 exit 1，通知看起来像「构建失败」，
# 实际上镜像已构建并部署。
#
# 用法（本地）：
#   scp scripts/remote-build-wrapper.sh server:/tmp/
#   ssh server 'bash /tmp/remote-build-wrapper.sh [/tmp/build-web-xxx.sh]'   # 立即返回
#   ssh server 'tail -5 /tmp/build-status'                                    # 轮询状态
#
# 状态文件 /tmp/build-status 形如：
#   running 2026-12-06T03:20:00+08:00
#   exit:0 done:2026-12-06T03:45:12+08:00
set -u
BUILD_SCRIPT="${1:-/tmp/build-web-1.30.32.sh}"
STATUS=/tmp/build-status
LOG=/tmp/build-run.log

if [ ! -f "$BUILD_SCRIPT" ]; then
  echo "build script not found: $BUILD_SCRIPT" >&2
  exit 2
fi

echo "running $(date -Is)" > "$STATUS"
# setsid + nohup：完全脱离当前 SSH 会话；stdin 关掉，避免守护进程被挂起
setsid nohup bash -c "bash '$BUILD_SCRIPT' >> '$LOG' 2>&1; echo \"exit:\$? done:\$(date -Is)\" >> '$STATUS'" \
  >/dev/null 2>&1 < /dev/null &

echo "build started: $BUILD_SCRIPT"
echo "poll with: tail -3 $STATUS"

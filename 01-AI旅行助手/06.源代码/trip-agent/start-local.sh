#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
python_bin=""
if [[ -n "${TRIP_AGENT_PYTHON:-}" ]]; then
  candidates=("$TRIP_AGENT_PYTHON")
else
  candidates=(python3 python3.13 python3.12 python3.11 python3.10)
fi
for candidate in "${candidates[@]}"; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 10))'; then
    python_bin="$candidate"
    break
  fi
done
if [[ -z "$python_bin" ]]; then
  echo "需要 Python 3.10 或更新版本；可设置 TRIP_AGENT_PYTHON 指定解释器。" >&2
  exit 1
fi

if [[ -n "${TRIP_AGENT_KEY_FILE:-}" && ! -r "${TRIP_AGENT_KEY_FILE}" ]]; then
  echo "无法读取 TRIP_AGENT_KEY_FILE 指向的密钥文件。" >&2
  exit 1
fi

echo "Trip Agent 地址：http://${TRIP_AGENT_HOST:-127.0.0.1}:${TRIP_AGENT_PORT:-8765}/"
if [[ -z "${TRIP_AGENT_KEY_FILE:-}" ]]; then
  echo "演示模式：点击网页中的「无需密钥，打开完整示例行程」。"
else
  echo "已配置密钥文件；可使用 DeepSeek 生成及调整行程。"
fi
echo "按 Ctrl+C 停止服务。"
exec "$python_bin" server.py

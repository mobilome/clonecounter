#!/bin/bash
# 克隆计数工具 - 启动脚本

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

ENV_NAME="clonecounter"
PORT="${PORT:-5000}"

# ── Conda 初始化 ──────────────────────────────────────────────────────
if ! command -v conda &>/dev/null; then
    for p in ~/anaconda3 ~/miniconda3 /opt/anaconda3 /opt/miniconda3; do
        [[ -f "$p/etc/profile.d/conda.sh" ]] && { source "$p/etc/profile.d/conda.sh"; break; }
    done
fi
command -v conda &>/dev/null || { echo "错误: 未找到 conda"; exit 1; }
eval "$(conda shell.bash hook 2>/dev/null)"

# ── 环境 & 依赖 ───────────────────────────────────────────────────────
if conda env list | grep -qE "^${ENV_NAME}[[:space:]]"; then
    conda activate "$ENV_NAME"
else
    conda create -n "$ENV_NAME" python=3.12 -y -q
    conda activate "$ENV_NAME"
    pip install -q -r requirements.txt
fi

# ── 启动 ──────────────────────────────────────────────────────────────
echo "====================================="
echo "  克隆计数工具"
echo "  http://localhost:${PORT}"
echo "====================================="
exec python3 app.py




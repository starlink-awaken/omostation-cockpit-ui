#!/usr/bin/env bash
# Cockpit UI 构建演示。
# 运行：cd omostation-cockpit-ui && bun install && bash examples/cockpit_ui_demo.sh
set -euo pipefail
echo "== 类型检查 =="
bun run typecheck
echo "== 构建 =="
bun run build
echo "== 产物 =="
ls -la dist | head -8

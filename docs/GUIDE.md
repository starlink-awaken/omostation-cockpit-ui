# Cockpit UI 引导与使用手册

> Cockpit 的 Web 控制台前端（React + Vite + Tailwind）。

## 这是什么

Cockpit UI 是 L3 统一入口的**表现层**：把 CLI/Web 能力以仪表盘形式呈现，
构建产物作为静态资源挂载到 cockpit。

## 安装

```bash
bun install
```

## 快速开始

```bash
bun run dev        # 本地开发（默认走 vite 代理到 cockpit）
bun run build      # 类型检查 + 构建
bun run test:unit  # 单元测试（vitest）
```

## 命令参考

| 命令 | 用途 |
|---|---|
| `bun run dev` | 开发服务器 |
| `bun run build` | `tsc --noEmit` + `vite build` |
| `bun run typecheck` | 仅类型检查 |
| `bun run lint` | ESLint |
| `bun run test:unit` | vitest |
| `bun run test:e2e` | Playwright 页面冒烟 |

## 示例

- [`../examples/cockpit_ui_demo.sh`](../examples/cockpit_ui_demo.sh)

## 延伸阅读

- [README.md](../README.md) · [docs/ARCHITECTURE.md](ARCHITECTURE.md)

# 交互小组件与声明式几何示例

展示四类纯离线交互小组件（`reveal`、`quiz`、`scoreboard`、`flip`）及基于 `JxgScene` JSON 的声明式 JSXGraph 几何图。

构建与预览：

```bash
bun run dev:widgets
bun run build:widgets
```

独立 JSXGraph 几何编辑器构建：

```bash
bun run dev:jxg
bun run build:jxg
```

说明：本示例使用系统字体回退以保持演示目录轻巧；若正式对外分发，请按 `docs/fonts-and-licenses.md` 为最终文案制作字体子集。

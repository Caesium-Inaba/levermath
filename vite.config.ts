import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const root = fileURLToPath(new URL('.', import.meta.url))
const examples = new Set(['origami-ellipse', 'vector-p-norm', 'widgets-demo'])
const jxgAutoExamples = new Set(['origami-ellipse', 'vector-p-norm', 'widgets-demo'])
const fontLicenses = [
  ['Latin Modern · GUST Font License', 'licenses/GUST-FONT-LICENSE.TXT'],
  ['Latin Modern · LPPL 1.3c', 'licenses/LPPL-1.3c.txt'],
  ['Noto Serif SC · SIL OFL 1.1', 'licenses/Noto-Serif-SC-OFL-1.1.txt'],
] as const
const componentLicenses = [
  ['LeverMaTH', 'LICENSE'],
  ['JSXGraph', 'licenses/JSXGraph-LICENSE.MIT.txt'],
  ['KaTeX 与其字体', 'licenses/KaTeX-LICENSE.txt'],
] as const

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function licenseBlock(title: string, file: string): string {
  const text = readFileSync(resolve(root, file), 'utf8')
  return `<h3>${escapeHtml(title)}</h3><pre>${escapeHtml(text)}</pre>`
}

function licensePanel(): string {
  const notices = fontLicenses.map(([title, file]) => licenseBlock(title, file)).join('')
  // 字体许可直接展开；组件许可文本随单文件保留但不渲染，避免设置面板混杂。
  const components = componentLicenses.map(([title, file]) => licenseBlock(title, file)).join('')

  return `<details id="levermath-licenses"><summary>字体许可</summary><div><button type="button" onclick="this.closest('details').removeAttribute('open')" style="float:right;margin-left:12px">收起</button></div>${notices}</details><template id="levermath-component-licenses">${components}</template>`
}

function componentLicenseNotice(): string {
  const components = componentLicenses.map(([title, file]) => licenseBlock(title, file)).join('')
  return `<template id="levermath-component-licenses">${components}</template><details style="position:fixed;left:8px;bottom:6px;z-index:50;max-width:min(560px,94vw);max-height:70vh;overflow:auto;font:11px system-ui,sans-serif;color:#aebbc5;background:#1b2633;border:1px solid #304154;border-radius:4px;padding:3px 6px"><summary style="cursor:pointer">许可</summary>${components}</details>`
}

// 开发阶段源码分离；发布时 JS、CSS、图片、字体与必要的许可文本一并内联。
export default defineConfig(({ mode }) => {
  if (mode === 'jxg-editor') {
    return {
      root,
      base: './',
      plugins: [
        viteSingleFile(),
        {
          name: 'levermath-jxg-licenses',
          apply: 'build',
          transformIndexHtml(html: string) {
            return html.replace('</body>', `${componentLicenseNotice()}\n</body>`)
          },
        },
      ],
      build: {
        outDir: resolve(root, 'dist/jxg-editor'),
        emptyOutDir: true,
        target: 'es2019',
        cssCodeSplit: false,
        assetsInlineLimit: 100_000_000,
        rollupOptions: {
          input: resolve(root, 'jxg-editor.html'),
        },
      },
    }
  }

  const example = examples.has(mode) ? mode : null
  const editorEnabled = process.env.LEVERMATH_EDITOR !== '0'
  // 选项 A：默认轻量模板不强塞 JSXGraph；自带 JSXGraph 的示例或显式 LEVERMATH_JXG=1 启用内联几何编辑器。
  const jxgInline =
    process.env.LEVERMATH_JXG === '1' ||
    (process.env.LEVERMATH_JXG !== '0' && example !== null && jxgAutoExamples.has(example))

  return {
    root: example ? resolve(root, 'examples', example) : root,
    base: './',
    define: {
      __LEVERMATH_EDITOR__: JSON.stringify(editorEnabled),
    },
    resolve: {
      alias: {
        '@levermath-editor': resolve(
          root,
          editorEnabled ? 'src/editor/editor.ts' : 'src/editor/disabled.ts',
        ),
        '@levermath-jxg-runtime': resolve(
          root,
          jxgInline ? 'src/engine/jxg-scene.ts' : 'src/engine/jxg-scene-disabled.ts',
        ),
        '@levermath-jxg-editor': resolve(
          root,
          editorEnabled && jxgInline ? 'src/editor/jxg/enabled.ts' : 'src/editor/jxg/disabled.ts',
        ),
      },
    },
    plugins: [
      viteSingleFile(),
      {
        name: 'levermath-licenses',
        apply: 'build',
        transformIndexHtml(html: string) {
          return html.replace('</body>', `${licensePanel()}\n</body>`)
        },
      },
    ],
    build: {
      outDir: resolve(root, 'dist', ...(example ? ['examples', example] : [])),
      // 仅示例目录清空自身；根 dist/ 不清空，避免误删 dist/examples/ 与 dist/jxg-editor/
      emptyOutDir: example !== null,
      target: 'es2019',
      cssCodeSplit: false,
      assetsInlineLimit: 100_000_000,
    },
  }
})

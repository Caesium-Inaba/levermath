import './editor.css'
import {
  ENTER_OPTIONS,
  MOVE_EASE_OPTIONS,
  TRANSITION_OPTIONS,
  type EnterName,
  type FrameSpec,
  type MoveEaseName,
  type TransitionName,
} from '../engine/types'
import { playEnterPreview } from '../engine/enter'
import { playEmphasisPreview, playMotionPreview } from '../engine/motion'
import { normalizeTransition } from '../engine/morph'
import {
  applyEditsToSpecs,
  buildEditsFromSpecs,
  buildExportHtml,
  clearDraft,
  cloneEdits,
  downloadTextFile,
  findNewNonAsciiChars,
  loadDraft,
  parseEdits,
  saveDraft,
  suggestedExportName,
} from './edits'
import {
  appendFrameElement,
  deleteFrameChild,
  duplicateFrameChild,
  getFrameChild,
  hasNestedTex,
  isInteractiveElement,
  isJxgSceneElement,
  isPureTexElement,
  isWidgetElement,
  listInlineTex,
  mutateFrameChild,
  pxValue,
  reorderFrameChild,
  setOptionalAttr,
  updateInlineTex,
} from './html-dom'
import { openKatexModal } from './katex-modal'
import { openWidgetModal } from './widget-modal'
import {
  WIDGET_LABELS,
  buildWidgetHtml,
  readWidgetConfig,
  serializeWidgetConfig,
  type WidgetType,
} from '../engine/widgets'
import {
  defaultJxgScene,
  exportJxgHtmlSnippet,
  parseJxgScene,
  serializeJxgScene,
  type JxgScene,
} from './jxg/schema'
import { JXG_INLINE_ENABLED, openJxgEditorModal } from '@levermath-jxg-editor'
import type { DeckEditorHost, DeckEdits, EditorController } from './types'

const MAX_HISTORY = 50
const HANDLES = [
  ['nw', 0, 0],
  ['n', 0.5, 0],
  ['ne', 1, 0],
  ['e', 1, 0.5],
  ['se', 1, 1],
  ['s', 0.5, 1],
  ['sw', 0, 1],
  ['w', 0, 0.5],
] as const

interface StageRect {
  left: number
  top: number
  width: number
  height: number
}

interface DragState {
  kind: 'move' | 'resize'
  handle?: string
  childIndex: number
  startClientX: number
  startClientY: number
  startRect: StageRect
  liveEl: HTMLElement
  moved: boolean
}

function rgbToHex(color: string): string {
  const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  if (!m) return '#000000'
  const toHex = (v: string) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0')
  return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`
}

function elementRectInStage(el: HTMLElement, stageEl: HTMLElement, scale: number): StageRect {
  const sr = stageEl.getBoundingClientRect()
  const er = el.getBoundingClientRect()
  return {
    left: (er.left - sr.left) / scale,
    top: (er.top - sr.top) / scale,
    width: er.width / scale,
    height: er.height / scale,
  }
}

export function createEditor(host: DeckEditorHost): EditorController {
  let openState = false
  let selectedChild: number | null = null
  let hoverChild: number | null = null
  let snapGrid = false
  let drag: DragState | null = null
  let inlineClose: (() => void) | null = null
  let modalClose: (() => void) | null = null

  let history: DeckEdits[] = []
  let historyPos = -1

  // UI 节点
  let topbar: HTMLElement | null = null
  let draftBar: HTMLElement | null = null
  let panel: HTMLElement | null = null
  let overlay: HTMLElement | null = null
  let undoBtn: HTMLButtonElement | null = null
  let redoBtn: HTMLButtonElement | null = null
  let delBtn: HTMLButtonElement | null = null
  let dupBtn: HTMLButtonElement | null = null
  let gridBtn: HTMLButtonElement | null = null
  let draftChecked = false

  const deckMain = host.root.querySelector<HTMLElement>('.deck-main')!

  const currentEdits = (): DeckEdits =>
    buildEditsFromSpecs(host.getBaseSpecs(), host.getSpecs(), host.getDefaultTransition())

  const pushHistory = (edits: DeckEdits): void => {
    const snap = cloneEdits(edits)
    history = history.slice(0, historyPos + 1)
    history.push(snap)
    if (history.length > MAX_HISTORY) {
      history.shift()
    }
    historyPos = history.length - 1
    saveDraft(snap)
    updateToolbarButtons()
  }

  const commitSpecs = (nextSpecs: FrameSpec[], targetIndex = host.getCurrentIndex(), record = true): void => {
    const prevSpecs = host.getSpecs()
    const safeIndex = Math.max(0, Math.min(nextSpecs.length - 1, targetIndex))
    if (nextSpecs.length === prevSpecs.length && nextSpecs.every((s, i) => s.id === prevSpecs[i].id)) {
      const cur = nextSpecs[safeIndex]
      const prev = prevSpecs[safeIndex]
      if (cur && prev && (cur.html !== prev.html || cur.name !== prev.name || cur.transition !== prev.transition)) {
        host.updateFrame(safeIndex, cur)
      } else {
        host.replaceAllFrames(nextSpecs, safeIndex)
      }
    } else {
      host.replaceAllFrames(nextSpecs, safeIndex)
    }
    if (record) pushHistory(currentEdits())
    renderOverlay()
    renderPanel()
  }

  const currentFrameEl = (): HTMLElement | null => {
    const frames = host.stageEl.querySelectorAll<HTMLElement>(':scope > .frame')
    return frames[host.getCurrentIndex()] ?? null
  }

  const currentSpec = (): FrameSpec | null => host.getSpecs()[host.getCurrentIndex()] ?? null

  const updateToolbarButtons = (): void => {
    if (undoBtn) undoBtn.disabled = historyPos <= 0
    if (redoBtn) redoBtn.disabled = historyPos >= history.length - 1
    if (delBtn) delBtn.disabled = selectedChild === null
    if (dupBtn) dupBtn.disabled = selectedChild === null
    if (gridBtn) gridBtn.classList.toggle('active', snapGrid)
  }

  const syncOverlayTransform = (): void => {
    if (!overlay) return
    overlay.style.transform = host.stageEl.style.transform
  }

  const previewThemeColors = (): { bg: string; color: string } => {
    const cs = getComputedStyle(host.stageEl)
    return {
      bg: cs.backgroundColor || '#18232d',
      color: cs.color || '#e8eef2',
    }
  }

  const closeInlineEditor = (): void => {
    inlineClose?.()
    inlineClose = null
  }

  const applyUndoRedo = (delta: number): void => {
    const target = historyPos + delta
    if (target < 0 || target >= history.length) return
    closeInlineEditor()
    historyPos = target
    const edits = cloneEdits(history[historyPos])
    const defaultTr = normalizeTransition(edits.defaultTransition ?? 'morph')
    host.setDefaultTransition(defaultTr)
    const specs = applyEditsToSpecs(host.getBaseSpecs(), edits)
    selectedChild = null
    host.replaceAllFrames(specs, Math.min(host.getCurrentIndex(), specs.length - 1))
    saveDraft(edits)
    updateToolbarButtons()
    renderOverlay()
    renderPanel()
    host.showToast(delta < 0 ? '已撤销' : '已重做')
  }

  const snapValue = (n: number): number => (snapGrid ? Math.round(n / 8) * 8 : Math.round(n))

  const updateElementLiveAndSpec = (
    childIndex: number,
    mutator: (el: HTMLElement) => void,
    reMountFrame: boolean,
  ): void => {
    const specs = host.getSpecs().map((s) => ({ ...s }))
    const idx = host.getCurrentIndex()
    const spec = specs[idx]
    if (!spec) return
    const nextHtml = mutateFrameChild(spec.html, childIndex, mutator)
    spec.html = nextHtml

    if (reMountFrame) {
      commitSpecs(specs, idx, true)
    } else {
      // 快路径：原地改样式/属性，避免销毁 JSXGraph 实例
      const frame = currentFrameEl()
      const liveEl = frame?.children[childIndex] as HTMLElement | undefined
      if (liveEl) mutator(liveEl)
      const prevSpecs = host.getSpecs()
      prevSpecs[idx] = spec
      host.updateFrame(idx, spec, false)
      pushHistory(currentEdits())
      renderOverlay()
      renderPanel()
    }
  }

  const updateCurrentFrameHtml = (nextHtml: string, nextSelected: number | null = selectedChild): void => {
    const specs = host.getSpecs().map((s) => ({ ...s }))
    const idx = host.getCurrentIndex()
    const spec = specs[idx]
    if (!spec) return
    spec.html = nextHtml
    selectedChild = nextSelected
    commitSpecs(specs, idx, true)
  }

  // 直接从纯净 spec.html 补丁，同时原地更新 liveEl（拖拽结束后用，交互区不销毁重挂）
  const applyGeometryPatch = (childIndex: number, rect: Partial<StageRect>): void => {
    const specs = host.getSpecs().map((s) => ({ ...s }))
    const idx = host.getCurrentIndex()
    const spec = specs[idx]
    if (!spec) return
    const { el: target } = getFrameChild(spec.html, childIndex)
    const keepLive = target ? isInteractiveElement(target) : false
    spec.html = mutateFrameChild(spec.html, childIndex, (el) => {
      if (rect.left !== undefined) el.style.left = `${snapValue(rect.left)}px`
      if (rect.top !== undefined) el.style.top = `${snapValue(rect.top)}px`
      if (rect.width !== undefined) el.style.width = `${Math.max(12, snapValue(rect.width))}px`
      if (rect.height !== undefined) el.style.height = `${Math.max(12, snapValue(rect.height))}px`
    })
    if (keepLive) {
      const frame = currentFrameEl()
      const liveEl = frame?.children[childIndex] as HTMLElement | undefined
      if (liveEl) {
        if (rect.left !== undefined) liveEl.style.left = `${snapValue(rect.left)}px`
        if (rect.top !== undefined) liveEl.style.top = `${snapValue(rect.top)}px`
        if (rect.width !== undefined) liveEl.style.width = `${Math.max(12, snapValue(rect.width))}px`
        if (rect.height !== undefined) liveEl.style.height = `${Math.max(12, snapValue(rect.height))}px`
      }
      host.updateFrame(idx, spec, false)
      pushHistory(currentEdits())
      renderOverlay()
      renderPanel()
      return
    }
    commitSpecs(specs, idx, true)
  }

  const openInlineTextEditor = (childIndex: number): void => {
    closeInlineEditor()
    const spec = currentSpec()
    const frame = currentFrameEl()
    const liveEl = frame?.children[childIndex] as HTMLElement | undefined
    if (!spec || !liveEl || !overlay) return
    const { el: cleanEl } = getFrameChild(spec.html, childIndex)
    if (!cleanEl) return

    const rect = elementRectInStage(liveEl, host.stageEl, host.getScale())
    const input = document.createElement('textarea')
    input.className = 'lm-ed-inline-input'
    input.value = cleanEl.innerHTML.replace(/<br\s*\/?>/gi, '\n')
    input.style.left = `${Math.max(8, rect.left)}px`
    input.style.top = `${Math.max(8, rect.top)}px`
    input.style.width = `${Math.max(220, Math.min(900, rect.width + 20))}px`
    input.style.height = `${Math.max(64, Math.min(360, rect.height + 20))}px`

    let closed = false
    const finish = (save: boolean): void => {
      if (closed) return
      closed = true
      document.removeEventListener('keydown', onKey, true)
      input.remove()
      inlineClose = null
      if (save) {
        const htmlText = input.value.replace(/\r?\n/g, '<br>')
        updateCurrentFrameHtml(
          mutateFrameChild(spec.html, childIndex, (el) => {
            el.innerHTML = htmlText
          }),
          childIndex,
        )
      }
    }

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        finish(false)
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        e.stopPropagation()
        finish(true)
      }
    }

    input.addEventListener('blur', () => finish(true))
    document.addEventListener('keydown', onKey, true)
    overlay.appendChild(input)
    inlineClose = () => finish(false)
    input.focus()
    input.select()
  }

  const openFormulaEditorForChild = (childIndex: number, texIndex: number): void => {
    const spec = currentSpec()
    if (!spec) return
    const { el: cleanEl } = getFrameChild(spec.html, childIndex)
    if (!cleanEl) return
    let targetNode: HTMLElement | null = cleanEl
    if (texIndex >= 0) {
      targetNode = cleanEl.querySelectorAll<HTMLElement>('[data-tex]')[texIndex] ?? null
    }
    if (!targetNode) return
    const colors = previewThemeColors()
    modalClose?.()
    modalClose = openKatexModal({
      title: texIndex < 0 ? '编辑公式块（LaTeX 源码 → KaTeX）' : `编辑行内公式 #${texIndex + 1}`,
      initialTex: targetNode.dataset.tex ?? '',
      initialDisplay: targetNode.dataset.display === '1',
      previewBg: colors.bg,
      previewColor: colors.color,
      onConfirm: (tex, display) => {
        const nextHtml = updateInlineTex(spec.html, childIndex, texIndex, tex, display)
        updateCurrentFrameHtml(nextHtml, childIndex)
        host.showToast('公式已更新')
      },
    })
  }

  const addTextBlock = (): void => {
    const spec = currentSpec()
    if (!spec) return
    const snippet =
      '<div class="lm-added-text" style="left:120px;top:120px;width:480px;font-size:32px;line-height:1.45;color:var(--ink)">双击编辑文字</div>'
    const { html, newIndex } = appendFrameElement(spec.html, snippet)
    updateCurrentFrameHtml(html, newIndex)
    host.showToast('已添加文本框（双击即可改字）')
  }

  const addFormulaBlock = (): void => {
    const spec = currentSpec()
    if (!spec) return
    const colors = previewThemeColors()
    modalClose?.()
    modalClose = openKatexModal({
      title: '新建公式块（LaTeX 源码 → KaTeX）',
      initialTex: '\\frac{x^2}{a^2} + \\frac{y^2}{b^2} = 1',
      initialDisplay: true,
      previewBg: colors.bg,
      previewColor: colors.color,
      onConfirm: (tex, display) => {
        const esc = tex.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
        const disp = display ? ' data-display="1"' : ''
        const snippet = `<div data-tex="${esc}"${disp} style="left:360px;top:280px;font-size:36px;color:var(--ink)"></div>`
        const { html, newIndex } = appendFrameElement(spec.html, snippet)
        updateCurrentFrameHtml(html, newIndex)
        host.showToast('已插入公式块')
      },
    })
  }

  const themePreviewVars = () => {
    const cs = getComputedStyle(host.stageEl)
    const rs = getComputedStyle(document.documentElement)
    return {
      bg: cs.backgroundColor || rs.getPropertyValue('--bg').trim() || '#18232d',
      ink: cs.color || rs.getPropertyValue('--ink').trim() || '#e8eef2',
      muted: rs.getPropertyValue('--muted').trim() || '#8a8275',
      grid: rs.getPropertyValue('--grid').trim() || '#40515e',
      accent: rs.getPropertyValue('--accent').trim() || '#2d6cdf',
    }
  }

  const addWidgetBlock = (): void => {
    const spec = currentSpec()
    if (!spec) return
    modalClose?.()
    modalClose = openWidgetModal({
      previewVars: themePreviewVars(),
      onConfirm: (type, cfg) => {
        const snippet = buildWidgetHtml(type, cfg)
        const { html, newIndex } = appendFrameElement(spec.html, snippet)
        updateCurrentFrameHtml(html, newIndex)
        host.showToast(`已插入「${WIDGET_LABELS[type]}」`)
      },
    })
  }

  const editWidgetForChild = (childIndex: number): void => {
    const spec = currentSpec()
    if (!spec) return
    const { el: cleanEl } = getFrameChild(spec.html, childIndex)
    if (!cleanEl || !isWidgetElement(cleanEl)) return
    const type = cleanEl.dataset.widget as WidgetType
    const initialConfig = readWidgetConfig(cleanEl) ?? undefined
    modalClose?.()
    modalClose = openWidgetModal({
      initialType: type,
      initialConfig,
      lockType: true,
      previewVars: themePreviewVars(),
      onConfirm: (_t, cfg) => {
        const nextHtml = mutateFrameChild(spec.html, childIndex, (el) => {
          const script = el.querySelector<HTMLScriptElement>(':scope > script.lm-w-cfg')
          if (script) {
            script.textContent = serializeWidgetConfig(cfg)
          } else {
            const sc = document.createElement('script')
            sc.type = 'application/json'
            sc.className = 'lm-w-cfg'
            sc.textContent = serializeWidgetConfig(cfg)
            el.appendChild(sc)
          }
        })
        updateCurrentFrameHtml(nextHtml, childIndex)
        host.showToast('小组件配置已更新')
      },
    })
  }

  const openJxgJsonPasteModal = (initialJson: string, onConfirm: (scene: JxgScene) => void): void => {
    const mask = document.createElement('div')
    mask.className = 'lm-ed-modal-mask'
    mask.dataset.lmRuntime = '1'
    const modal = document.createElement('div')
    modal.className = 'lm-ed-modal'
    modal.style.width = 'min(640px, 94vw)'
    const head = document.createElement('div')
    head.className = 'lm-ed-modal-head'
    const title = document.createElement('h3')
    title.className = 'lm-ed-modal-title'
    title.textContent = '粘贴 JSXGraph 几何场景 JSON'
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'lm-ed-btn'
    closeBtn.textContent = '关闭'
    head.append(title, closeBtn)
    const hint = document.createElement('p')
    hint.className = 'lm-ed-hint'
    hint.textContent = '当前构建为轻量模板（未内联 JSXGraph），请使用独立工具 dist/jxg-editor/jxg-editor.html 画图后导出 JSON 粘贴至此；或使用 LEVERMATH_JXG=1 构建以启用内联画板弹窗。'
    const ta = document.createElement('textarea')
    ta.className = 'lm-ed-textarea'
    ta.style.minHeight = '200px'
    ta.value = initialJson
    const err = document.createElement('div')
    err.className = 'lm-ed-katex-error'
    const foot = document.createElement('div')
    foot.className = 'lm-ed-modal-foot'
    const okBtn = document.createElement('button')
    okBtn.type = 'button'
    okBtn.className = 'lm-ed-btn primary'
    okBtn.textContent = '应用 JSON 场景'
    foot.append(err, okBtn)
    const close = (): void => { mask.remove() }
    closeBtn.addEventListener('click', close)
    mask.addEventListener('click', (e) => { if (e.target === mask) close() })
    okBtn.addEventListener('click', () => {
      try {
        const parsed = parseJxgScene(JSON.parse(ta.value))
        if (!parsed) {
          err.textContent = '需要合法的 JxgScene JSON（含 version: 1 与 objects 数组）。'
          return
        }
        onConfirm(parsed)
        close()
      } catch {
        err.textContent = 'JSON 格式有误，请检查括号与引号。'
      }
    })
    modal.append(head, hint, ta, foot)
    mask.appendChild(modal)
    document.body.appendChild(mask)
  }

  const addJxgBlock = (): void => {
    const spec = currentSpec()
    if (!spec) return
    const insertScene = (scene: JxgScene): void => {
      const snippet = exportJxgHtmlSnippet(scene)
      const { html, newIndex } = appendFrameElement(spec.html, snippet)
      updateCurrentFrameHtml(html, newIndex)
      host.showToast('已插入声明式 JSXGraph 几何图')
    }
    if (JXG_INLINE_ENABLED) {
      modalClose?.()
      modalClose = openJxgEditorModal(defaultJxgScene(), insertScene)
      return
    }
    openJxgJsonPasteModal(JSON.stringify(defaultJxgScene(), null, 2), insertScene)
  }

  const editJxgForChild = (childIndex: number): void => {
    const spec = currentSpec()
    if (!spec) return
    const { el: cleanEl } = getFrameChild(spec.html, childIndex)
    if (!cleanEl || !isJxgSceneElement(cleanEl)) return
    const script = cleanEl.querySelector<HTMLScriptElement>(':scope > script.lm-jxg-cfg')
    let initial: JxgScene = defaultJxgScene()
    if (script?.textContent) {
      try {
        initial = parseJxgScene(JSON.parse(script.textContent)) ?? initial
      } catch {
        // 回退默认场景
      }
    }
    const saveScene = (scene: JxgScene): void => {
      const nextHtml = mutateFrameChild(spec.html, childIndex, (el) => {
        const sc = el.querySelector<HTMLScriptElement>(':scope > script.lm-jxg-cfg')
        if (sc) {
          sc.textContent = serializeJxgScene(scene)
        } else {
          const n = document.createElement('script')
          n.type = 'application/json'
          n.className = 'lm-jxg-cfg'
          n.textContent = serializeJxgScene(scene)
          el.appendChild(n)
        }
      })
      updateCurrentFrameHtml(nextHtml, childIndex)
      host.showToast('几何场景已更新')
    }
    if (JXG_INLINE_ENABLED) {
      modalClose?.()
      modalClose = openJxgEditorModal(initial, saveScene)
      return
    }
    openJxgJsonPasteModal(JSON.stringify(initial, null, 2), saveScene)
  }

  const addImageBlock = (): void => {
    const spec = currentSpec()
    if (!spec) return
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return
      if (file.size > 512 * 1024) {
        host.showToast(`提示：图片较大（${Math.round(file.size / 1024)} KB），内联后会增加单文件体积`)
      }
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = String(reader.result ?? '')
        if (!dataUrl.startsWith('data:image/')) return
        const alt = file.name.replace(/"/g, '&quot;')
        const snippet = `<img src="${dataUrl}" alt="${alt}" style="left:320px;top:180px;width:420px;height:auto;display:block">`
        const { html, newIndex } = appendFrameElement(spec.html, snippet)
        updateCurrentFrameHtml(html, newIndex)
        host.showToast('已插入本地图片（已 DataURL 内联）')
      }
      reader.readAsDataURL(file)
    })
    input.click()
  }

  const deleteSelected = (): void => {
    if (selectedChild === null) return
    const spec = currentSpec()
    if (!spec) return
    const nextHtml = deleteFrameChild(spec.html, selectedChild)
    updateCurrentFrameHtml(nextHtml, null)
    host.showToast('已删除元素（可按 Ctrl+Z 撤销）')
  }

  const duplicateSelected = (): void => {
    if (selectedChild === null) return
    const spec = currentSpec()
    if (!spec) return
    const { html, newIndex } = duplicateFrameChild(spec.html, selectedChild)
    updateCurrentFrameHtml(html, newIndex >= 0 ? newIndex : selectedChild)
    host.showToast('已复制元素')
  }

  const exportHtml = (): void => {
    const edits = currentEdits()
    const addedChars = findNewNonAsciiChars(host.getBaseSpecs(), host.getSpecs())
    const html = buildExportHtml(edits, host.getPristineAppHtml(), host.getPristineAppClass())
    downloadTextFile(html, suggestedExportName('-edited', 'html'), 'text/html;charset=utf-8')
    clearDraft()
    if (addedChars.length > 0) {
      host.showToast(`已导出 HTML；检测到 ${addedChars.length} 个新增字符，跨机演示建议从源码重裁字集`)
    } else {
      host.showToast('已导出可二次编辑的单文件 HTML')
    }
  }

  const exportPatchJson = (): void => {
    const edits = currentEdits()
    downloadTextFile(
      JSON.stringify(edits, null, 2),
      suggestedExportName('-edits', 'json'),
      'application/json;charset=utf-8',
    )
    host.showToast('已导出补丁 JSON')
  }

  const importPatchJson = (): void => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const parsed = parseEdits(JSON.parse(String(reader.result ?? '')))
          if (!parsed) {
            host.showToast('JSON 补丁格式无效')
            return
          }
          host.setDefaultTransition(normalizeTransition(parsed.defaultTransition ?? 'morph'))
          const specs = applyEditsToSpecs(host.getBaseSpecs(), parsed)
          selectedChild = null
          commitSpecs(specs, 0, true)
          host.showToast('已导入补丁 JSON')
        } catch {
          host.showToast('无法解析 JSON 补丁文件')
        }
      }
      reader.readAsText(file, 'utf-8')
    })
    input.click()
  }

  const resetAllEdits = (): void => {
    if (!window.confirm('确定还原为文件最初未修改的内容吗？（可通过 Ctrl+Z 撤销）')) return
    clearDraft()
    host.setDefaultTransition('morph')
    selectedChild = null
    commitSpecs(host.getBaseSpecs().map((s) => ({ ...s })), 0, true)
    host.showToast('已还原到原始课件')
  }

  // 根据舞台坐标命中顶层子元素（从上层 DOM 往下找，跳过不可见元素）
  const hitTestChild = (clientX: number, clientY: number): number | null => {
    const frame = currentFrameEl()
    if (!frame) return null
    const children = Array.from(frame.children) as HTMLElement[]
    for (let i = children.length - 1; i >= 0; i--) {
      const el = children[i]
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) continue
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return i
      }
    }
    return null
  }

  const renderOverlay = (): void => {
    if (!overlay || !openState) return
    syncOverlayTransform()
    overlay.classList.toggle('grid-on', snapGrid)
    overlay.innerHTML = ''
    const frame = currentFrameEl()
    if (!frame) return
    const scale = host.getScale()
    const children = Array.from(frame.children) as HTMLElement[]

    children.forEach((el, idx) => {
      const rect = elementRectInStage(el, host.stageEl, scale)
      if (rect.width <= 0 || rect.height <= 0) return

      // JSXGraph 交互容器 / 声明式几何 / 交互小组件防误触遮罩
      if (isInteractiveElement(el) || isJxgSceneElement(el) || isWidgetElement(el)) {
        const mask = document.createElement('div')
        mask.className = 'lm-ed-interactive-mask'
        mask.style.left = `${rect.left}px`
        mask.style.top = `${rect.top}px`
        mask.style.width = `${rect.width}px`
        mask.style.height = `${rect.height}px`
        const tag = document.createElement('span')
        tag.className = 'lm-ed-interactive-tag'
        if (isWidgetElement(el)) {
          const wt = el.dataset.widget as WidgetType
          tag.textContent = `小组件 · ${WIDGET_LABELS[wt] ?? wt}（双击配置）`
        } else if (isJxgSceneElement(el)) {
          tag.textContent = JXG_INLINE_ENABLED ? '几何场景 · 双击打开编辑器' : '几何场景 · 双击编辑 JSON'
        } else {
          tag.textContent = '源码交互区 · 仅可调外框'
        }
        mask.appendChild(tag)
        overlay!.appendChild(mask)
      }

      // 分步角标：直接画在叠加层上，绝不写入 .frame
      const badges: Array<{ cls: string; text: string }> = []
      if (el.hasAttribute('data-enter')) {
        const st = Number(el.dataset.step ?? 1) || 1
        badges.push({ cls: '', text: `S${st} · ${el.dataset.enter || 'up'}` })
      }
      if (el.hasAttribute('data-move-step')) {
        badges.push({ cls: 'move', text: `M${el.dataset.moveStep}` })
      }
      if (el.hasAttribute('data-emphasis')) {
        badges.push({ cls: 'emph', text: `E${el.dataset.emphasisStep ?? 2}` })
      }
      if (badges.length > 0) {
        let offsetX = 0
        badges.forEach((b) => {
          const span = document.createElement('span')
          span.className = `lm-ed-badge ${b.cls}`
          span.textContent = b.text
          span.style.left = `${Math.max(0, rect.left + offsetX)}px`
          span.style.top = `${Math.max(20, rect.top - 2)}px`
          overlay!.appendChild(span)
          offsetX += b.text.length * 9 + 18
        })
      }

      if (hoverChild === idx && selectedChild !== idx) {
        const box = document.createElement('div')
        box.className = 'lm-ed-hover-box'
        box.style.left = `${rect.left}px`
        box.style.top = `${rect.top}px`
        box.style.width = `${rect.width}px`
        box.style.height = `${rect.height}px`
        overlay!.appendChild(box)
      }
    })

    if (selectedChild !== null && children[selectedChild]) {
      const selEl = children[selectedChild]
      const rect = elementRectInStage(selEl, host.stageEl, scale)
      const box = document.createElement('div')
      box.className = 'lm-ed-sel-box'
      box.style.left = `${rect.left}px`
      box.style.top = `${rect.top}px`
      box.style.width = `${rect.width}px`
      box.style.height = `${rect.height}px`
      overlay.appendChild(box)

      HANDLES.forEach(([key, fx, fy]) => {
        const h = document.createElement('div')
        h.className = 'lm-ed-handle'
        h.dataset.h = key
        h.style.left = `${rect.left + rect.width * fx}px`
        h.style.top = `${rect.top + rect.height * fy}px`
        h.addEventListener('pointerdown', (e) => {
          e.stopPropagation()
          e.preventDefault()
          startDrag('resize', selectedChild!, e.clientX, e.clientY, key)
        })
        overlay!.appendChild(h)
      })
    }
  }

  const startDrag = (
    kind: 'move' | 'resize',
    childIndex: number,
    clientX: number,
    clientY: number,
    handle?: string,
  ): void => {
    const frame = currentFrameEl()
    const liveEl = frame?.children[childIndex] as HTMLElement | undefined
    if (!liveEl) return
    const rect = elementRectInStage(liveEl, host.stageEl, host.getScale())
    drag = {
      kind,
      handle,
      childIndex,
      startClientX: clientX,
      startClientY: clientY,
      startRect: rect,
      liveEl,
      moved: false,
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
  }

  const onPointerMove = (e: PointerEvent): void => {
    if (!drag) return
    const scale = host.getScale()
    const dx = (e.clientX - drag.startClientX) / scale
    const dy = (e.clientY - drag.startClientY) / scale
    if (Math.hypot(dx, dy) > 2) drag.moved = true
    if (!drag.moved) return

    const { startRect, liveEl, kind, handle } = drag
    if (kind === 'move') {
      const left = snapValue(startRect.left + dx)
      const top = snapValue(startRect.top + dy)
      liveEl.style.left = `${left}px`
      liveEl.style.top = `${top}px`
    } else if (handle) {
      let left = startRect.left
      let top = startRect.top
      let width = startRect.width
      let height = startRect.height
      if (handle.includes('e')) width = Math.max(16, startRect.width + dx)
      if (handle.includes('s')) height = Math.max(16, startRect.height + dy)
      if (handle.includes('w')) {
        const nextW = Math.max(16, startRect.width - dx)
        left = startRect.left + (startRect.width - nextW)
        width = nextW
      }
      if (handle.includes('n')) {
        const nextH = Math.max(16, startRect.height - dy)
        top = startRect.top + (startRect.height - nextH)
        height = nextH
      }
      liveEl.style.left = `${snapValue(left)}px`
      liveEl.style.top = `${snapValue(top)}px`
      liveEl.style.width = `${snapValue(width)}px`
      liveEl.style.height = `${snapValue(height)}px`
    }
    renderOverlay()
  }

  const onPointerUp = (): void => {
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    if (!drag) return
    const cur = drag
    drag = null
    if (!cur.moved) return
    const rect: Partial<StageRect> = {
      left: parseFloat(cur.liveEl.style.left),
      top: parseFloat(cur.liveEl.style.top),
    }
    if (cur.kind === 'resize') {
      rect.width = parseFloat(cur.liveEl.style.width)
      rect.height = parseFloat(cur.liveEl.style.height)
    }
    applyGeometryPatch(cur.childIndex, rect)
  }

  const field = (labelText: string, control: HTMLElement): HTMLElement => {
    const wrap = document.createElement('div')
    wrap.className = 'lm-ed-field'
    const label = document.createElement('label')
    label.textContent = labelText
    wrap.append(label, control)
    return wrap
  }

  const numInput = (val: number, onCommit: (n: number) => void): HTMLInputElement => {
    const input = document.createElement('input')
    input.type = 'number'
    input.className = 'lm-ed-input'
    input.value = String(Math.round(val))
    input.addEventListener('change', () => {
      const n = Number(input.value)
      if (Number.isFinite(n)) onCommit(n)
    })
    return input
  }

  const renderFramePanel = (container: HTMLElement): void => {
    const specs = host.getSpecs()
    const idx = host.getCurrentIndex()
    const spec = specs[idx]
    if (!spec) return

    const sec = document.createElement('div')
    sec.className = 'lm-ed-section'
    const t = document.createElement('div')
    t.className = 'lm-ed-section-title'
    t.textContent = `当前帧（第 ${idx + 1} / ${specs.length} 页）`
    sec.appendChild(t)

    const nameInput = document.createElement('input')
    nameInput.className = 'lm-ed-input'
    nameInput.value = spec.name
    nameInput.addEventListener('change', () => {
      const next = specs.map((s) => ({ ...s }))
      next[idx].name = nameInput.value.trim() || next[idx].id
      commitSpecs(next, idx, true)
    })
    sec.appendChild(field('帧名称', nameInput))

    const idInfo = document.createElement('p')
    idInfo.className = 'lm-ed-hint'
    idInfo.textContent = `帧 ID：${spec.id}`
    sec.appendChild(idInfo)

    const trSelect = document.createElement('select')
    trSelect.className = 'lm-ed-select'
    TRANSITION_OPTIONS.forEach((opt) => {
      const o = document.createElement('option')
      o.value = opt.value
      o.textContent = opt.label
      trSelect.appendChild(o)
    })
    trSelect.value = normalizeTransition(spec.transition ?? host.getDefaultTransition())
    trSelect.addEventListener('change', () => {
      const next = specs.map((s) => ({ ...s }))
      next[idx].transition = normalizeTransition(trSelect.value)
      commitSpecs(next, idx, true)
    })
    sec.appendChild(field('切入本帧的过渡样式（data-transition）', trSelect))

    const trBtns = document.createElement('div')
    trBtns.className = 'lm-ed-row'
    const previewTr = document.createElement('button')
    previewTr.type = 'button'
    previewTr.className = 'lm-ed-btn'
    previewTr.textContent = '试播切换'
    previewTr.addEventListener('click', () => {
      host.previewTransition(normalizeTransition(trSelect.value))
    })
    const applyAllTr = document.createElement('button')
    applyAllTr.type = 'button'
    applyAllTr.className = 'lm-ed-btn'
    applyAllTr.textContent = '应用全部页'
    applyAllTr.addEventListener('click', () => {
      const chosen = normalizeTransition(trSelect.value)
      host.setDefaultTransition(chosen)
      const next = specs.map((s) => ({ ...s, transition: chosen }))
      commitSpecs(next, idx, true)
      host.showToast(`已将全部页切换设为 ${chosen}`)
    })
    trBtns.append(previewTr, applyAllTr)
    sec.appendChild(trBtns)

    const orderSec = document.createElement('div')
    orderSec.className = 'lm-ed-section'
    const ot = document.createElement('div')
    ot.className = 'lm-ed-section-title'
    ot.textContent = '帧管理'
    orderSec.appendChild(ot)

    const row1 = document.createElement('div')
    row1.className = 'lm-ed-grid-2'
    const upBtn = document.createElement('button')
    upBtn.type = 'button'
    upBtn.className = 'lm-ed-btn'
    upBtn.textContent = '↑ 上移一页'
    upBtn.disabled = idx === 0
    upBtn.addEventListener('click', () => {
      const next = specs.slice()
      ;[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]
      commitSpecs(next, idx - 1, true)
    })
    const downBtn = document.createElement('button')
    downBtn.type = 'button'
    downBtn.className = 'lm-ed-btn'
    downBtn.textContent = '↓ 下移一页'
    downBtn.disabled = idx >= specs.length - 1
    downBtn.addEventListener('click', () => {
      const next = specs.slice()
      ;[next[idx], next[idx + 1]] = [next[idx + 1], next[idx]]
      commitSpecs(next, idx + 1, true)
    })
    const dupFrameBtn = document.createElement('button')
    dupFrameBtn.type = 'button'
    dupFrameBtn.className = 'lm-ed-btn'
    dupFrameBtn.textContent = '复制本页'
    dupFrameBtn.addEventListener('click', () => {
      const newId = `frame-${Date.now().toString(36)}`
      const copy: FrameSpec = { ...spec, id: newId, name: `${spec.name}（副本）` }
      const next = specs.slice()
      next.splice(idx + 1, 0, copy)
      commitSpecs(next, idx + 1, true)
    })
    const newFrameBtn = document.createElement('button')
    newFrameBtn.type = 'button'
    newFrameBtn.className = 'lm-ed-btn'
    newFrameBtn.textContent = '新建空白页'
    newFrameBtn.addEventListener('click', () => {
      const newId = `frame-${Date.now().toString(36)}`
      const blank: FrameSpec = {
        id: newId,
        name: `新页 ${specs.length + 1}`,
        html: '<h1 style="left:64px;top:72px;width:960px;font-size:48px;color:var(--ink)">新页面标题</h1>\n<p class="sub" style="left:64px;top:170px;width:960px;font-size:32px;color:var(--muted)">双击编辑文字，或使用顶部“+ 公式”插入 KaTeX 公式</p>',
        transition: host.getDefaultTransition(),
      }
      const next = specs.slice()
      next.splice(idx + 1, 0, blank)
      commitSpecs(next, idx + 1, true)
    })
    row1.append(upBtn, downBtn, dupFrameBtn, newFrameBtn)
    orderSec.appendChild(row1)

    const delFrameBtn = document.createElement('button')
    delFrameBtn.type = 'button'
    delFrameBtn.className = 'lm-ed-btn danger'
    delFrameBtn.textContent = '删除当前页'
    delFrameBtn.disabled = specs.length <= 1
    delFrameBtn.addEventListener('click', () => {
      if (specs.length <= 1) return
      const next = specs.slice()
      next.splice(idx, 1)
      commitSpecs(next, Math.max(0, idx - 1), true)
    })
    orderSec.appendChild(delFrameBtn)

    const tip = document.createElement('p')
    tip.className = 'lm-ed-hint'
    tip.textContent = '提示：点击舞台任意元素可拖动/缩放；双击文本直接改字，双击公式打开 KaTeX 实时源码编辑；按方向键微调 1px（Shift 10px）。'

    container.append(sec, orderSec, tip)
  }

  const renderElementPanel = (container: HTMLElement, childIndex: number): void => {
    const spec = currentSpec()
    const frame = currentFrameEl()
    const liveEl = frame?.children[childIndex] as HTMLElement | undefined
    if (!spec || !liveEl) {
      selectedChild = null
      renderFramePanel(container)
      return
    }
    const { el: cleanEl } = getFrameChild(spec.html, childIndex)
    if (!cleanEl) {
      selectedChild = null
      renderFramePanel(container)
      return
    }

    const headSec = document.createElement('div')
    headSec.className = 'lm-ed-section'
    const headTitle = document.createElement('div')
    headTitle.className = 'lm-ed-section-title'
    headTitle.textContent = `选中元素 <${cleanEl.tagName.toLowerCase()}>`
    const deselectBtn = document.createElement('button')
    deselectBtn.type = 'button'
    deselectBtn.className = 'lm-ed-btn'
    deselectBtn.textContent = '返回帧'
    deselectBtn.addEventListener('click', () => {
      selectedChild = null
      updateToolbarButtons()
      renderOverlay()
      renderPanel()
    })
    headTitle.appendChild(deselectBtn)
    headSec.appendChild(headTitle)

    if (isWidgetElement(cleanEl)) {
      const wt = cleanEl.dataset.widget as WidgetType
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'lm-ed-btn primary'
      btn.textContent = `配置「${WIDGET_LABELS[wt] ?? wt}」`
      btn.addEventListener('click', () => editWidgetForChild(childIndex))
      headSec.appendChild(btn)
    } else if (isJxgSceneElement(cleanEl)) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'lm-ed-btn primary'
      btn.textContent = JXG_INLINE_ENABLED ? '打开 JSXGraph 几何编辑器' : '编辑几何场景 JSON'
      btn.addEventListener('click', () => editJxgForChild(childIndex))
      headSec.appendChild(btn)
    } else if (isInteractiveElement(cleanEl)) {
      const warn = document.createElement('div')
      warn.className = 'lm-ed-warn'
      warn.textContent = '这是手写 TypeScript 的 JSXGraph 交互区，保持原样不被反向解析；新建的可视化几何图请使用顶部“+几何”按钮。'
      headSec.appendChild(warn)
    }

    // 布局 section
    const rect = elementRectInStage(liveEl, host.stageEl, host.getScale())
    const geoSec = document.createElement('div')
    geoSec.className = 'lm-ed-section'
    const gt = document.createElement('div')
    gt.className = 'lm-ed-section-title'
    gt.textContent = '位置与尺寸（1280×720 舞台坐标）'
    geoSec.appendChild(gt)
    const geoGrid = document.createElement('div')
    geoGrid.className = 'lm-ed-grid-2'
    geoGrid.append(
      field('X (left)', numInput(pxValue(cleanEl.style.left, rect.left), (v) => applyGeometryPatch(childIndex, { left: v }))),
      field('Y (top)', numInput(pxValue(cleanEl.style.top, rect.top), (v) => applyGeometryPatch(childIndex, { top: v }))),
      field('宽 W', numInput(pxValue(cleanEl.style.width, rect.width), (v) => applyGeometryPatch(childIndex, { width: v }))),
      field('高 H', numInput(pxValue(cleanEl.style.height, rect.height), (v) => applyGeometryPatch(childIndex, { height: v }))),
    )
    geoSec.appendChild(geoGrid)

    const alignRow = document.createElement('div')
    alignRow.className = 'lm-ed-grid-2'
    const centerX = document.createElement('button')
    centerX.type = 'button'
    centerX.className = 'lm-ed-btn'
    centerX.textContent = '水平居中'
    centerX.addEventListener('click', () => {
      applyGeometryPatch(childIndex, { left: (host.stageWidth - rect.width) / 2 })
    })
    const centerY = document.createElement('button')
    centerY.type = 'button'
    centerY.className = 'lm-ed-btn'
    centerY.textContent = '垂直居中'
    centerY.addEventListener('click', () => {
      applyGeometryPatch(childIndex, { top: (host.stageHeight - rect.height) / 2 })
    })
    alignRow.append(centerX, centerY)
    geoSec.appendChild(alignRow)

    const zRow = document.createElement('div')
    zRow.className = 'lm-ed-row'
    ;([
      ['置顶', 'front'],
      ['上移', 'forward'],
      ['下移', 'backward'],
      ['置底', 'back'],
    ] as const).forEach(([label, mode]) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'lm-ed-btn'
      b.textContent = label
      b.addEventListener('click', () => {
        const res = reorderFrameChild(spec.html, childIndex, mode)
        updateCurrentFrameHtml(res.html, res.newIndex)
      })
      zRow.appendChild(b)
    })
    geoSec.appendChild(zRow)

    // KaTeX 公式专区
    let texSec: HTMLElement | null = null
    if (isPureTexElement(cleanEl)) {
      texSec = document.createElement('div')
      texSec.className = 'lm-ed-section'
      const tt = document.createElement('div')
      tt.className = 'lm-ed-section-title'
      tt.textContent = 'KaTeX 公式（源码实时渲染）'
      texSec.appendChild(tt)
      const previewCode = document.createElement('div')
      previewCode.className = 'lm-ed-chip'
      previewCode.textContent = cleanEl.dataset.tex || '(空)'
      previewCode.title = '点击打开实时公式编辑器'
      previewCode.addEventListener('click', () => openFormulaEditorForChild(childIndex, -1))
      const openBtn = document.createElement('button')
      openBtn.type = 'button'
      openBtn.className = 'lm-ed-btn primary'
      openBtn.textContent = '打开 KaTeX 实时编辑器'
      openBtn.addEventListener('click', () => openFormulaEditorForChild(childIndex, -1))
      texSec.append(previewCode, openBtn)
    } else if (hasNestedTex(cleanEl)) {
      texSec = document.createElement('div')
      texSec.className = 'lm-ed-section'
      const tt = document.createElement('div')
      tt.className = 'lm-ed-section-title'
      tt.textContent = '段落内的行内公式（点击编辑源码）'
      texSec.appendChild(tt)
      const chips = document.createElement('div')
      chips.className = 'lm-ed-chips'
      listInlineTex(cleanEl).forEach((hit) => {
        const chip = document.createElement('button')
        chip.type = 'button'
        chip.className = 'lm-ed-chip'
        chip.textContent = hit.tex
        chip.title = `编辑公式 #${hit.texIndex + 1}`
        chip.addEventListener('click', () => openFormulaEditorForChild(childIndex, hit.texIndex))
        chips.appendChild(chip)
      })
      texSec.appendChild(chips)
    }

    // 外观 section
    const styleSec = document.createElement('div')
    styleSec.className = 'lm-ed-section'
    const stTitle = document.createElement('div')
    stTitle.className = 'lm-ed-section-title'
    stTitle.textContent = '外观样式'
    styleSec.appendChild(stTitle)
    const computed = getComputedStyle(liveEl)
    const styleGrid = document.createElement('div')
    styleGrid.className = 'lm-ed-grid-2'
    const fsInput = numInput(pxValue(cleanEl.style.fontSize || computed.fontSize, 32), (v) => {
      updateElementLiveAndSpec(childIndex, (el) => {
        el.style.fontSize = `${Math.max(10, Math.min(240, v))}px`
      }, false)
    })
    const colorInput = document.createElement('input')
    colorInput.type = 'color'
    colorInput.className = 'lm-ed-input'
    colorInput.style.height = '28px'
    colorInput.style.padding = '2px'
    colorInput.value = rgbToHex(computed.color)
    colorInput.addEventListener('change', () => {
      updateElementLiveAndSpec(childIndex, (el) => {
        el.style.color = colorInput.value
      }, false)
    })
    styleGrid.append(field('字号 (px)', fsInput), field('文字色', colorInput))
    styleSec.appendChild(styleGrid)

    // 动画与标识 section
    const animSec = document.createElement('div')
    animSec.className = 'lm-ed-section'
    const at = document.createElement('div')
    at.className = 'lm-ed-section-title'
    at.textContent = '动画与跨帧身份'
    animSec.appendChild(at)

    const kInput = document.createElement('input')
    kInput.className = 'lm-ed-input'
    kInput.placeholder = '如 title（留空表示不参与 morph）'
    kInput.value = cleanEl.getAttribute('data-k') ?? ''
    kInput.addEventListener('change', () => {
      updateElementLiveAndSpec(childIndex, (el) => setOptionalAttr(el, 'data-k', kInput.value), true)
    })
    animSec.appendChild(field('跨帧标识（data-k）', kInput))

    const enterSelect = document.createElement('select')
    enterSelect.className = 'lm-ed-select'
    const noneOpt = document.createElement('option')
    noneOpt.value = ''
    noneOpt.textContent = '无入场动画'
    enterSelect.appendChild(noneOpt)
    ENTER_OPTIONS.forEach((opt) => {
      const o = document.createElement('option')
      o.value = opt.value
      o.textContent = opt.label
      enterSelect.appendChild(o)
    })
    enterSelect.value = cleanEl.getAttribute('data-enter') ?? ''

    const stepInput = document.createElement('input')
    stepInput.type = 'number'
    stepInput.min = '1'
    stepInput.className = 'lm-ed-input'
    stepInput.value = cleanEl.getAttribute('data-step') ?? '1'

    const syncEnter = (): void => {
      updateElementLiveAndSpec(childIndex, (el) => {
        if (enterSelect.value) {
          el.setAttribute('data-enter', enterSelect.value as EnterName)
          const st = Math.max(1, Number(stepInput.value) || 1)
          if (st > 1) el.setAttribute('data-step', String(st))
          else el.removeAttribute('data-step')
        } else {
          el.removeAttribute('data-enter')
          el.removeAttribute('data-step')
        }
      }, false)
    }
    enterSelect.addEventListener('change', syncEnter)
    stepInput.addEventListener('change', syncEnter)

    const enterGrid = document.createElement('div')
    enterGrid.className = 'lm-ed-grid-2'
    enterGrid.append(field('入场预设（data-enter）', enterSelect), field('步序（data-step）', stepInput))
    animSec.appendChild(enterGrid)

    const playEnterBtn = document.createElement('button')
    playEnterBtn.type = 'button'
    playEnterBtn.className = 'lm-ed-btn'
    playEnterBtn.textContent = '试播入场动画'
    playEnterBtn.disabled = !enterSelect.value
    playEnterBtn.addEventListener('click', () => {
      if (liveEl) playEnterPreview(liveEl)
    })
    animSec.appendChild(playEnterBtn)

    // 帧内平移 & 强调
    const moveStepIn = document.createElement('input')
    moveStepIn.type = 'number'
    moveStepIn.min = '0'
    moveStepIn.className = 'lm-ed-input'
    moveStepIn.placeholder = '如 2（0=关闭）'
    moveStepIn.value = cleanEl.getAttribute('data-move-step') ?? ''

    const moveEaseSel = document.createElement('select')
    moveEaseSel.className = 'lm-ed-select'
    MOVE_EASE_OPTIONS.forEach((opt) => {
      const o = document.createElement('option')
      o.value = opt.value
      o.textContent = opt.label
      moveEaseSel.appendChild(o)
    })
    moveEaseSel.value = cleanEl.getAttribute('data-move-ease') ?? 'smooth'

    const moveXIn = document.createElement('input')
    moveXIn.type = 'number'
    moveXIn.className = 'lm-ed-input'
    moveXIn.value = cleanEl.getAttribute('data-move-x') ?? '0'

    const moveYIn = document.createElement('input')
    moveYIn.type = 'number'
    moveYIn.className = 'lm-ed-input'
    moveYIn.value = cleanEl.getAttribute('data-move-y') ?? '0'

    const syncMove = (): void => {
      updateElementLiveAndSpec(childIndex, (el) => {
        const ms = Number(moveStepIn.value)
        if (Number.isInteger(ms) && ms > 1) {
          el.setAttribute('data-move-step', String(ms))
          el.setAttribute('data-move-x', String(Number(moveXIn.value) || 0))
          el.setAttribute('data-move-y', String(Number(moveYIn.value) || 0))
          el.setAttribute('data-move-ease', moveEaseSel.value as MoveEaseName)
        } else {
          el.removeAttribute('data-move-step')
          el.removeAttribute('data-move-x')
          el.removeAttribute('data-move-y')
          el.removeAttribute('data-move-ease')
        }
      }, false)
    }
    moveStepIn.addEventListener('change', syncMove)
    moveEaseSel.addEventListener('change', syncMove)
    moveXIn.addEventListener('change', syncMove)
    moveYIn.addEventListener('change', syncMove)

    const moveGrid = document.createElement('div')
    moveGrid.className = 'lm-ed-grid-2'
    moveGrid.append(
      field('平移步序（move-step）', moveStepIn),
      field('缓动（move-ease）', moveEaseSel),
      field('ΔX (px)', moveXIn),
      field('ΔY (px)', moveYIn),
    )
    animSec.appendChild(moveGrid)

    const moveBtn = document.createElement('button')
    moveBtn.type = 'button'
    moveBtn.className = 'lm-ed-btn'
    moveBtn.textContent = '试播平移'
    moveBtn.disabled = !cleanEl.getAttribute('data-move-step')
    moveBtn.addEventListener('click', () => {
      if (liveEl) {
        void playMotionPreview(liveEl).then(() => {
          setTimeout(() => {
            if (liveEl) liveEl.style.transform = ''
          }, 350)
        })
      }
    })
    animSec.appendChild(moveBtn)

    const emphSel = document.createElement('select')
    emphSel.className = 'lm-ed-select'
    emphSel.innerHTML = '<option value="">无原地强调</option><option value="pulse">脉冲强调（pulse）</option>'
    emphSel.value = cleanEl.getAttribute('data-emphasis') ?? ''
    const emphStepIn = document.createElement('input')
    emphStepIn.type = 'number'
    emphStepIn.min = '2'
    emphStepIn.className = 'lm-ed-input'
    emphStepIn.value = cleanEl.getAttribute('data-emphasis-step') ?? '2'
    const syncEmph = (): void => {
      updateElementLiveAndSpec(childIndex, (el) => {
        if (emphSel.value) {
          el.setAttribute('data-emphasis', emphSel.value)
          el.setAttribute('data-emphasis-step', String(Math.max(2, Number(emphStepIn.value) || 2)))
        } else {
          el.removeAttribute('data-emphasis')
          el.removeAttribute('data-emphasis-step')
        }
      }, false)
    }
    emphSel.addEventListener('change', syncEmph)
    emphStepIn.addEventListener('change', syncEmph)
    const emphGrid = document.createElement('div')
    emphGrid.className = 'lm-ed-grid-2'
    emphGrid.append(field('原地强调', emphSel), field('强调步序', emphStepIn))
    animSec.appendChild(emphGrid)

    const emphBtn = document.createElement('button')
    emphBtn.type = 'button'
    emphBtn.className = 'lm-ed-btn'
    emphBtn.textContent = '试播强调'
    emphBtn.disabled = !emphSel.value
    emphBtn.addEventListener('click', () => {
      if (liveEl) void playEmphasisPreview(liveEl)
    })
    animSec.appendChild(emphBtn)

    // 原始 HTML 片段（纯公式、交互容器、小组件、声明式几何跳过直接覆写以免误毁 JSON）
    if (
      !isPureTexElement(cleanEl) &&
      !isInteractiveElement(cleanEl) &&
      !isWidgetElement(cleanEl) &&
      !isJxgSceneElement(cleanEl)
    ) {
      const codeSec = document.createElement('div')
      codeSec.className = 'lm-ed-section'
      const ct = document.createElement('div')
      ct.className = 'lm-ed-section-title'
      ct.textContent = '内容源码（HTML / 文本）'
      const ta = document.createElement('textarea')
      ta.className = 'lm-ed-textarea'
      ta.value = cleanEl.innerHTML
      const applyCode = document.createElement('button')
      applyCode.type = 'button'
      applyCode.className = 'lm-ed-btn'
      applyCode.textContent = '应用源码改动'
      applyCode.addEventListener('click', () => {
        updateCurrentFrameHtml(
          mutateFrameChild(spec.html, childIndex, (el) => {
            el.innerHTML = ta.value
          }),
          childIndex,
        )
      })
      codeSec.append(ct, ta, applyCode)
      container.append(headSec, geoSec)
      if (texSec) container.appendChild(texSec)
      container.append(styleSec, animSec, codeSec)
      return
    }

    container.append(headSec, geoSec)
    if (texSec) container.appendChild(texSec)
    container.append(styleSec, animSec)
  }

  const renderPanel = (): void => {
    if (!panel || !openState) return
    panel.innerHTML = ''
    if (selectedChild !== null) {
      renderElementPanel(panel, selectedChild)
    } else {
      renderFramePanel(panel)
    }
    updateToolbarButtons()
  }

  const onOverlayPointerDown = (e: PointerEvent): void => {
    if (!openState || e.button !== 0) return
    if ((e.target as HTMLElement).classList.contains('lm-ed-handle')) return
    closeInlineEditor()
    const hit = hitTestChild(e.clientX, e.clientY)
    selectedChild = hit
    updateToolbarButtons()
    renderOverlay()
    renderPanel()
    if (hit !== null) {
      startDrag('move', hit, e.clientX, e.clientY)
    }
  }

  const onOverlayPointerMove = (e: PointerEvent): void => {
    if (!openState || drag) return
    const hit = hitTestChild(e.clientX, e.clientY)
    if (hit !== hoverChild) {
      hoverChild = hit
      renderOverlay()
    }
  }

  const onOverlayDblClick = (e: MouseEvent): void => {
    if (!openState) return
    const hit = hitTestChild(e.clientX, e.clientY)
    if (hit === null) return
    selectedChild = hit
    const spec = currentSpec()
    if (!spec) return
    const { el: cleanEl } = getFrameChild(spec.html, hit)
    if (!cleanEl) return

    if (isWidgetElement(cleanEl)) {
      editWidgetForChild(hit)
      return
    }
    if (isJxgSceneElement(cleanEl)) {
      editJxgForChild(hit)
      return
    }
    if (isInteractiveElement(cleanEl)) {
      host.showToast('手写交互脚本请在源码 interactive/*.ts 中修改；新建几何图请点“+几何”')
      return
    }
    if (isPureTexElement(cleanEl)) {
      openFormulaEditorForChild(hit, -1)
      return
    }
    if (hasNestedTex(cleanEl)) {
      // 尝试精准命中双击位置下的行内公式
      const frame = currentFrameEl()
      const liveEl = frame?.children[hit] as HTMLElement | undefined
      const texNodes = liveEl ? Array.from(liveEl.querySelectorAll<HTMLElement>('[data-tex]')) : []
      for (let i = 0; i < texNodes.length; i++) {
        const r = texNodes[i].getBoundingClientRect()
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          openFormulaEditorForChild(hit, i)
          return
        }
      }
      host.showToast('可在右侧面板点击对应公式芯片编辑，或在源码区修改混排段落')
      renderPanel()
      return
    }
    if (cleanEl.querySelector('svg, img') || cleanEl.tagName.toLowerCase() === 'img') {
      host.showToast('图形/图片请用右侧属性面板调整位置与尺寸')
      return
    }
    openInlineTextEditor(hit)
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!openState) return
    const t = e.target as HTMLElement | null
    const tag = t?.tagName?.toLowerCase() ?? ''
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) return
    if (document.querySelector('.lm-ed-modal-mask, .lm-jxg-modal-mask')) return

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      applyUndoRedo(e.shiftKey ? 1 : -1)
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      applyUndoRedo(1)
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedChild !== null) {
      e.preventDefault()
      duplicateSelected()
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      if (selectedChild !== null) {
        selectedChild = null
        renderOverlay()
        renderPanel()
      } else {
        close()
      }
      return
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedChild !== null) {
      e.preventDefault()
      deleteSelected()
      return
    }
    if (selectedChild !== null && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      const step = e.shiftKey ? 10 : 1
      const frame = currentFrameEl()
      const liveEl = frame?.children[selectedChild] as HTMLElement | undefined
      if (!liveEl) return
      const rect = elementRectInStage(liveEl, host.stageEl, host.getScale())
      const next: Partial<StageRect> = {}
      if (e.key === 'ArrowLeft') next.left = rect.left - step
      if (e.key === 'ArrowRight') next.left = rect.left + step
      if (e.key === 'ArrowUp') next.top = rect.top - step
      if (e.key === 'ArrowDown') next.top = rect.top + step
      applyGeometryPatch(selectedChild, next)
    }
  }

  const makeBtn = (label: string, onClick: () => void, cls = ''): HTMLButtonElement => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `lm-ed-btn ${cls}`.trim()
    b.textContent = label
    b.addEventListener('click', onClick)
    return b
  }

  const buildDraftBanner = (): void => {
    if (draftChecked) return
    draftChecked = true
    const draft = loadDraft()
    if (!draft) return
    const embedded = currentEdits()
    if (JSON.stringify(draft.edits) === JSON.stringify(embedded)) return

    draftBar = document.createElement('div')
    draftBar.className = 'lm-ed-draft-bar'
    const timeStr = new Date(draft.savedAt).toLocaleTimeString('zh-CN', { hour12: false })
    const label = document.createElement('span')
    label.textContent = `检测到浏览器本地未导出草稿（保存于 ${timeStr}），是否恢复？`
    const restoreBtn = makeBtn('恢复草稿', () => {
      host.setDefaultTransition(normalizeTransition(draft.edits.defaultTransition ?? 'morph'))
      const specs = applyEditsToSpecs(host.getBaseSpecs(), draft.edits)
      commitSpecs(specs, 0, true)
      draftBar?.remove()
      draftBar = null
      host.showToast('已恢复本地草稿')
    }, 'primary')
    const dropBtn = makeBtn('丢弃草稿', () => {
      clearDraft()
      draftBar?.remove()
      draftBar = null
      host.showToast('已丢弃草稿')
    })
    draftBar.append(label, restoreBtn, dropBtn)
    deckMain.insertBefore(draftBar, deckMain.firstChild)
  }

  const open = (): void => {
    if (openState) return
    openState = true
    host.root.classList.add('editing')
    host.setEditing(true)

    if (history.length === 0) {
      history = [cloneEdits(currentEdits())]
      historyPos = 0
    }

    topbar = document.createElement('div')
    topbar.className = 'lm-ed-topbar'
    const brand = document.createElement('span')
    brand.className = 'lm-ed-brand'
    brand.textContent = '编辑模式'
    const sep1 = document.createElement('span')
    sep1.className = 'lm-ed-sep'
    undoBtn = makeBtn('撤销', () => applyUndoRedo(-1))
    redoBtn = makeBtn('重做', () => applyUndoRedo(1))
    const sep2 = document.createElement('span')
    sep2.className = 'lm-ed-sep'
    const txtBtn = makeBtn('+文本', addTextBlock)
    const texBtn = makeBtn('+公式', addFormulaBlock)
    const imgBtn = makeBtn('+图片', addImageBlock)
    const widBtn = makeBtn('+组件', addWidgetBlock)
    const jxgBtn = makeBtn('+几何', addJxgBlock)
    dupBtn = makeBtn('复制', duplicateSelected)
    delBtn = makeBtn('删除', deleteSelected, 'danger')
    const sep3 = document.createElement('span')
    sep3.className = 'lm-ed-sep'
    gridBtn = makeBtn('吸附', () => {
      snapGrid = !snapGrid
      updateToolbarButtons()
      renderOverlay()
    })
    const spacer = document.createElement('span')
    spacer.className = 'lm-ed-spacer'
    const expJsonBtn = makeBtn('JSON↓', exportPatchJson)
    const impJsonBtn = makeBtn('JSON↑', importPatchJson)
    const resetBtn = makeBtn('还原', resetAllEdits)
    const expHtmlBtn = makeBtn('导出HTML', exportHtml, 'primary')
    const exitBtn = makeBtn('完成', close)
    topbar.append(
      brand,
      sep1,
      undoBtn,
      redoBtn,
      sep2,
      txtBtn,
      texBtn,
      imgBtn,
      widBtn,
      jxgBtn,
      dupBtn,
      delBtn,
      sep3,
      gridBtn,
      spacer,
      expJsonBtn,
      impJsonBtn,
      resetBtn,
      expHtmlBtn,
      exitBtn,
    )
    deckMain.insertBefore(topbar, deckMain.firstChild)

    buildDraftBanner()

    overlay = document.createElement('div')
    overlay.className = 'lm-ed-overlay'
    overlay.addEventListener('pointerdown', onOverlayPointerDown)
    overlay.addEventListener('pointermove', onOverlayPointerMove)
    overlay.addEventListener('dblclick', onOverlayDblClick)
    host.stageWrap.appendChild(overlay)

    panel = document.createElement('aside')
    panel.className = 'lm-ed-panel'
    host.root.appendChild(panel)

    document.addEventListener('keydown', onKeyDown, true)
    renderOverlay()
    renderPanel()
  }

  const close = (): void => {
    if (!openState) return
    closeInlineEditor()
    modalClose?.()
    modalClose = null
    openState = false
    selectedChild = null
    hoverChild = null
    host.root.classList.remove('editing')
    host.setEditing(false)
    document.removeEventListener('keydown', onKeyDown, true)
    topbar?.remove()
    topbar = null
    draftBar?.remove()
    draftBar = null
    overlay?.remove()
    overlay = null
    panel?.remove()
    panel = null
    undoBtn = null
    redoBtn = null
    delBtn = null
    dupBtn = null
    gridBtn = null
  }

  return {
    open,
    close,
    isOpen: () => openState,
    sync: () => {
      if (!openState) return
      selectedChild = null
      hoverChild = null
      renderOverlay()
      renderPanel()
    },
    destroy: () => {
      close()
    },
  }
}

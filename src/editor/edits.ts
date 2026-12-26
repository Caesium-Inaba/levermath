import type { DeckEdits, DeckFramePatch } from './types'
import type { FrameSpec, TransitionName } from '../engine/types'
import { normalizeTransition } from '../engine/morph'

export const EDITS_SCRIPT_ID = 'levermath-edits'

export function emptyEdits(): DeckEdits {
  return {
    version: 1,
    frames: {},
  }
}

export function cloneEdits(edits: DeckEdits): DeckEdits {
  return JSON.parse(JSON.stringify(edits)) as DeckEdits
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseEdits(raw: unknown): DeckEdits | null {
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.frames)) return null
  const frames: Record<string, DeckFramePatch> = {}
  for (const [id, entry] of Object.entries(raw.frames)) {
    if (!isRecord(entry)) continue
    const patch: DeckFramePatch = {}
    if (typeof entry.name === 'string') patch.name = entry.name
    if (typeof entry.transition === 'string') patch.transition = normalizeTransition(entry.transition)
    if (typeof entry.html === 'string') patch.html = entry.html
    frames[id] = patch
  }
  const edits: DeckEdits = { version: 1, frames }
  if (typeof raw.defaultTransition === 'string') {
    edits.defaultTransition = normalizeTransition(raw.defaultTransition)
  }
  if (Array.isArray(raw.order)) {
    edits.order = raw.order.filter((id): id is string => typeof id === 'string')
  }
  if (Array.isArray(raw.deletedIds)) {
    edits.deletedIds = raw.deletedIds.filter((id): id is string => typeof id === 'string')
  }
  return edits
}

export function readEmbeddedEdits(doc: Document = document): DeckEdits | null {
  const node = doc.getElementById(EDITS_SCRIPT_ID)
  if (!node || !node.textContent?.trim()) return null
  try {
    return parseEdits(JSON.parse(node.textContent))
  } catch (error) {
    console.warn('[levermath] 无法解析内嵌编辑补丁，将忽略：', error)
    return null
  }
}

export function serializeEditsJson(edits: DeckEdits): string {
  // 转义左尖括号，防止 JSON 内容里出现 </script> 提前闭合脚本标签
  return JSON.stringify(edits, null, 2).replace(/</g, '\\u003c')
}

export function applyEditsToSpecs(baseSpecs: FrameSpec[], edits: DeckEdits | null): FrameSpec[] {
  if (!edits) return baseSpecs.map((s) => ({ ...s }))

  const baseMap = new Map<string, FrameSpec>()
  baseSpecs.forEach((spec) => baseMap.set(spec.id, { ...spec }))
  const deleted = new Set(edits.deletedIds ?? [])

  const orderedIds: string[] = []
  const seen = new Set<string>()
  const pushId = (id: string) => {
    if (seen.has(id) || deleted.has(id)) return
    if (baseMap.has(id) || edits.frames[id]?.html !== undefined) {
      seen.add(id)
      orderedIds.push(id)
    }
  }

  if (edits.order && edits.order.length > 0) {
    edits.order.forEach(pushId)
  }
  baseSpecs.forEach((spec) => pushId(spec.id))
  Object.keys(edits.frames).forEach(pushId)

  const result = orderedIds.map((id): FrameSpec => {
    const base = baseMap.get(id)
    const patch = edits.frames[id]
    return {
      id,
      name: patch?.name ?? base?.name ?? id,
      html: patch?.html ?? base?.html ?? '',
      transition: (patch?.transition ?? base?.transition) as TransitionName | undefined,
    }
  })

  if (result.length === 0 && baseSpecs.length > 0) {
    return [{ ...baseSpecs[0] }]
  }
  return result
}

export function buildEditsFromSpecs(
  baseSpecs: FrameSpec[],
  currentSpecs: FrameSpec[],
  defaultTransition?: TransitionName,
): DeckEdits {
  const baseMap = new Map<string, FrameSpec>()
  baseSpecs.forEach((spec) => baseMap.set(spec.id, spec))
  const currentIds = new Set(currentSpecs.map((s) => s.id))

  const frames: Record<string, DeckFramePatch> = {}
  for (const spec of currentSpecs) {
    const base = baseMap.get(spec.id)
    if (!base) {
      frames[spec.id] = {
        name: spec.name,
        html: spec.html,
        ...(spec.transition ? { transition: spec.transition } : {}),
      }
      continue
    }
    const patch: DeckFramePatch = {}
    if (spec.name !== base.name) patch.name = spec.name
    if (spec.html !== base.html) patch.html = spec.html
    if ((spec.transition ?? '') !== (base.transition ?? '')) {
      patch.transition = spec.transition ?? 'morph'
    }
    if (Object.keys(patch).length > 0) {
      frames[spec.id] = patch
    }
  }

  const deletedIds = baseSpecs.filter((s) => !currentIds.has(s.id)).map((s) => s.id)
  const baseOrder = baseSpecs.map((s) => s.id)
  const curOrder = currentSpecs.map((s) => s.id)
  const orderChanged =
    baseOrder.length !== curOrder.length || baseOrder.some((id, i) => curOrder[i] !== id)

  const edits: DeckEdits = { version: 1, frames }
  if (defaultTransition && defaultTransition !== 'morph') {
    edits.defaultTransition = defaultTransition
  }
  if (orderChanged) edits.order = curOrder
  if (deletedIds.length > 0) edits.deletedIds = deletedIds
  return edits
}

export function hasAnyEdits(edits: DeckEdits | null): boolean {
  if (!edits) return false
  return (
    Object.keys(edits.frames).length > 0 ||
    (edits.deletedIds?.length ?? 0) > 0 ||
    (edits.order?.length ?? 0) > 0 ||
    (edits.defaultTransition !== undefined && edits.defaultTransition !== 'morph')
  )
}

function simpleHash(text: string): string {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

export function draftKey(): string {
  const sig = `${location.pathname}|${document.title}`
  return `levermath-draft:${simpleHash(sig)}`
}

export interface StoredDraft {
  savedAt: number
  edits: DeckEdits
}

export function saveDraft(edits: DeckEdits): void {
  try {
    if (!hasAnyEdits(edits)) {
      localStorage.removeItem(draftKey())
      return
    }
    const payload: StoredDraft = { savedAt: Date.now(), edits }
    localStorage.setItem(draftKey(), JSON.stringify(payload))
  } catch {
    // 隐私模式或存储配额不足时静默忽略，仍允许导出 HTML
  }
}

export function loadDraft(): StoredDraft | null {
  try {
    const raw = localStorage.getItem(draftKey())
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (!isRecord(parsed) || typeof parsed.savedAt !== 'number') return null
    const edits = parseEdits(parsed.edits)
    if (!edits || !hasAnyEdits(edits)) return null
    return { savedAt: parsed.savedAt, edits }
  } catch {
    return null
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(draftKey())
  } catch {
    // 忽略
  }
}

export function visibleTextOfSpecs(specs: FrameSpec[]): Set<string> {
  const chars = new Set<string>()
  for (const spec of specs) {
    const plain = spec.html
      .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
    for (const ch of spec.name + ' ' + plain) {
      if (ch.trim()) chars.add(ch)
    }
  }
  return chars
}

export function findNewNonAsciiChars(baseSpecs: FrameSpec[], currentSpecs: FrameSpec[]): string[] {
  const baseChars = visibleTextOfSpecs(baseSpecs)
  const curChars = visibleTextOfSpecs(currentSpecs)
  const added: string[] = []
  curChars.forEach((ch) => {
    if (ch.charCodeAt(0) > 127 && !baseChars.has(ch)) added.push(ch)
  })
  return added.sort()
}

export function suggestedExportName(suffix: string, ext: string): string {
  const last = location.pathname.split('/').pop() || 'slide.html'
  const clean = decodeURIComponent(last).replace(/\.[^.]+$/, '') || 'slide'
  const base = clean.endsWith(suffix) ? clean : `${clean}${suffix}`
  return `${base}.${ext}`
}

export function downloadTextFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function buildExportHtml(
  edits: DeckEdits,
  pristineAppHtml: string,
  pristineAppClass: string,
): string {
  const clone = document.documentElement.cloneNode(true) as HTMLElement

  // 清除运行时注入的编辑器浮层、遮罩与提示节点
  clone
    .querySelectorAll(
      '.lm-ed-overlay, .lm-ed-topbar, .lm-ed-panel, .lm-ed-modal-mask, .lm-ed-toast, .lm-ed-draft-bar, .lm-lic-backdrop, [data-lm-runtime="1"]',
    )
    .forEach((node) => node.remove())

  // 恢复原始 #app 内容，防止将 KaTeX / JSXGraph / 缩略图克隆污染进导出文件
  const app = clone.querySelector('#app')
  if (app) {
    app.innerHTML = pristineAppHtml
    if (pristineAppClass) app.setAttribute('class', pristineAppClass)
    else app.removeAttribute('class')
  }

  // 收起许可面板，保留完整许可文本与组件许可模板
  const licenses = clone.querySelector('#levermath-licenses')
  if (licenses) {
    licenses.removeAttribute('open')
    licenses.removeAttribute('data-modal-open')
  }

  // 更新或插入内嵌补丁脚本
  clone.querySelectorAll(`#${EDITS_SCRIPT_ID}`).forEach((node) => node.remove())
  const body = clone.querySelector('body')
  if (body && hasAnyEdits(edits)) {
    const script = document.createElement('script')
    script.type = 'application/json'
    script.id = EDITS_SCRIPT_ID
    script.textContent = `\n${serializeEditsJson(edits)}\n`
    body.appendChild(script)
  }

  return `<!doctype html>\n${clone.outerHTML}`
}

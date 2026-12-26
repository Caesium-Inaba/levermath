export interface InlineTexHit {
  texIndex: number
  tex: string
  display: boolean
}

export function parseFrameContainer(html: string): HTMLElement {
  const wrapper = document.createElement('div')
  wrapper.innerHTML = html
  return wrapper
}

export function getFrameChild(html: string, childIndex: number): {
  wrapper: HTMLElement
  el: HTMLElement | null
} {
  const wrapper = parseFrameContainer(html)
  const el = (wrapper.children[childIndex] as HTMLElement | undefined) ?? null
  return { wrapper, el }
}

export function mutateFrameChild(
  html: string,
  childIndex: number,
  mutator: (el: HTMLElement, wrapper: HTMLElement) => void,
): string {
  const { wrapper, el } = getFrameChild(html, childIndex)
  if (!el) return html
  mutator(el, wrapper)
  return wrapper.innerHTML
}

export function appendFrameElement(html: string, elHtml: string): {
  html: string
  newIndex: number
} {
  const wrapper = parseFrameContainer(html)
  const temp = document.createElement('div')
  temp.innerHTML = elHtml.trim()
  const node = temp.firstElementChild
  if (!node) return { html, newIndex: -1 }
  wrapper.appendChild(node)
  return { html: wrapper.innerHTML, newIndex: wrapper.children.length - 1 }
}

export function deleteFrameChild(html: string, childIndex: number): string {
  const { wrapper, el } = getFrameChild(html, childIndex)
  if (!el) return html
  el.remove()
  return wrapper.innerHTML
}

export function duplicateFrameChild(html: string, childIndex: number): {
  html: string
  newIndex: number
} {
  const { wrapper, el } = getFrameChild(html, childIndex)
  if (!el) return { html, newIndex: -1 }
  const copy = el.cloneNode(true) as HTMLElement
  const left = parseFloat(copy.style.left)
  const top = parseFloat(copy.style.top)
  if (!Number.isNaN(left)) copy.style.left = `${Math.round(left + 24)}px`
  if (!Number.isNaN(top)) copy.style.top = `${Math.round(top + 24)}px`
  // 避免复制后出现重复跨帧 morph key 造成身份冲突
  if (copy.hasAttribute('data-k')) copy.removeAttribute('data-k')
  wrapper.appendChild(copy)
  return { html: wrapper.innerHTML, newIndex: wrapper.children.length - 1 }
}

export function reorderFrameChild(
  html: string,
  childIndex: number,
  mode: 'front' | 'back' | 'forward' | 'backward',
): { html: string; newIndex: number } {
  const wrapper = parseFrameContainer(html)
  const children = Array.from(wrapper.children)
  const el = children[childIndex]
  if (!el) return { html, newIndex: childIndex }

  let target = childIndex
  if (mode === 'front') target = children.length - 1
  else if (mode === 'back') target = 0
  else if (mode === 'forward') target = Math.min(children.length - 1, childIndex + 1)
  else if (mode === 'backward') target = Math.max(0, childIndex - 1)

  if (target === childIndex) return { html, newIndex: childIndex }

  el.remove()
  if (target >= wrapper.children.length) {
    wrapper.appendChild(el)
  } else {
    wrapper.insertBefore(el, wrapper.children[target])
  }
  return { html: wrapper.innerHTML, newIndex: target }
}

export function listInlineTex(el: HTMLElement): InlineTexHit[] {
  const hits: InlineTexHit[] = []
  el.querySelectorAll<HTMLElement>('[data-tex]').forEach((node, idx) => {
    hits.push({
      texIndex: idx,
      tex: node.dataset.tex ?? '',
      display: node.dataset.display === '1',
    })
  })
  return hits
}

export function updateInlineTex(
  html: string,
  childIndex: number,
  texIndex: number,
  tex: string,
  display: boolean,
): string {
  return mutateFrameChild(html, childIndex, (el) => {
    const targets = el.querySelectorAll<HTMLElement>('[data-tex]')
    const node = texIndex < 0 ? el : targets[texIndex]
    if (!node) return
    node.dataset.tex = tex
    if (display) node.dataset.display = '1'
    else node.removeAttribute('data-display')
    delete node.dataset.rendered
    node.innerHTML = ''
  })
}

export function pxValue(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const n = parseFloat(raw)
  return Number.isFinite(n) ? Math.round(n) : fallback
}

export function setOptionalAttr(el: HTMLElement, attr: string, value: string): void {
  const trimmed = value.trim()
  if (trimmed) el.setAttribute(attr, trimmed)
  else el.removeAttribute(attr)
}

export function isPureTexElement(el: HTMLElement): boolean {
  return el.hasAttribute('data-tex')
}

export function isInteractiveElement(el: HTMLElement): boolean {
  return el.hasAttribute('data-interactive') || !!el.querySelector('[data-interactive]')
}

export function isWidgetElement(el: HTMLElement): boolean {
  return el.hasAttribute('data-widget')
}

export function isJxgSceneElement(el: HTMLElement): boolean {
  return el.hasAttribute('data-jxg-scene')
}

export function hasNestedTex(el: HTMLElement): boolean {
  return !el.hasAttribute('data-tex') && !!el.querySelector('[data-tex]')
}

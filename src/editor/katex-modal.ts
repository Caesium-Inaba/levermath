import katex from 'katex'

export interface KatexModalOptions {
  title?: string
  initialTex: string
  initialDisplay: boolean
  previewBg: string
  previewColor: string
  onConfirm: (tex: string, display: boolean) => void
}

interface SnippetItem {
  label: string
  insert: string
  cursorOffset?: number
}

const SNIPPETS: SnippetItem[] = [
  { label: '分式', insert: '\\frac{}{}', cursorOffset: 6 },
  { label: '根号', insert: '\\sqrt{}', cursorOffset: 6 },
  { label: '上标', insert: '^{}', cursorOffset: 2 },
  { label: '下标', insert: '_{}', cursorOffset: 2 },
  { label: '向量', insert: '\\vec{}', cursorOffset: 5 },
  { label: '范数', insert: '\\|\\|_p', cursorOffset: 2 },
  { label: '求和', insert: '\\sum_{i=1}^{n}', cursorOffset: 14 },
  { label: '积分', insert: '\\int_{a}^{b}', cursorOffset: 12 },
  { label: '极限', insert: '\\lim_{x\\to 0}', cursorOffset: 13 },
  { label: '分段', insert: '\\begin{cases}\n  , & x \\ge 0 \\\\\n  , & x < 0\n\\end{cases}', cursorOffset: 16 },
  { label: '矩阵', insert: '\\begin{pmatrix}\n  a & b \\\\\n  c & d\n\\end{pmatrix}', cursorOffset: 48 },
  { label: '≤', insert: '\\le ' },
  { label: '≥', insert: '\\ge ' },
  { label: '≠', insert: '\\neq ' },
  { label: '≈', insert: '\\approx ' },
  { label: '∈', insert: '\\in ' },
  { label: '⇒', insert: '\\Rightarrow ' },
  { label: '∞', insert: '\\infty' },
  { label: 'α', insert: '\\alpha' },
  { label: 'β', insert: '\\beta' },
  { label: 'θ', insert: '\\theta' },
  { label: 'π', insert: '\\pi' },
]

export function openKatexModal(opts: KatexModalOptions): () => void {
  const mask = document.createElement('div')
  mask.className = 'lm-ed-modal-mask'
  mask.dataset.lmRuntime = '1'

  const modal = document.createElement('div')
  modal.className = 'lm-ed-modal'

  const head = document.createElement('div')
  head.className = 'lm-ed-modal-head'
  const title = document.createElement('h3')
  title.className = 'lm-ed-modal-title'
  title.textContent = opts.title ?? '编辑 LaTeX 公式（实时 KaTeX 预览）'
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'lm-ed-btn'
  closeBtn.textContent = '关闭'
  head.append(title, closeBtn)

  const snippetsBar = document.createElement('div')
  snippetsBar.className = 'lm-ed-snippets'

  const split = document.createElement('div')
  split.className = 'lm-ed-katex-split'

  const leftCol = document.createElement('div')
  leftCol.className = 'lm-ed-field'
  const srcLabel = document.createElement('label')
  srcLabel.textContent = 'LaTeX 源码（可直接输入，无需外层 $ 符号）'
  const textarea = document.createElement('textarea')
  textarea.className = 'lm-ed-katex-source'
  textarea.value = opts.initialTex
  textarea.spellcheck = false
  textarea.placeholder = '例如：\\frac{x^2}{a^2} + \\frac{y^2}{b^2} = 1'
  leftCol.append(srcLabel, textarea)

  const rightCol = document.createElement('div')
  rightCol.className = 'lm-ed-field'
  const prevLabel = document.createElement('label')
  prevLabel.textContent = '实时渲染预览（沿用当前课件底色与字色）'
  const preview = document.createElement('div')
  preview.className = 'lm-ed-katex-preview'
  preview.style.background = opts.previewBg
  preview.style.color = opts.previewColor
  rightCol.append(prevLabel, preview)

  split.append(leftCol, rightCol)

  const status = document.createElement('div')
  status.className = 'lm-ed-katex-error'

  const foot = document.createElement('div')
  foot.className = 'lm-ed-modal-foot'

  const displayLabel = document.createElement('label')
  displayLabel.className = 'lm-ed-check'
  const displayCheck = document.createElement('input')
  displayCheck.type = 'checkbox'
  displayCheck.checked = opts.initialDisplay
  const displayText = document.createElement('span')
  displayText.textContent = '行间公式（data-display="1"）'
  displayLabel.append(displayCheck, displayText)

  const actions = document.createElement('div')
  actions.className = 'lm-ed-row'
  const cancelBtn = document.createElement('button')
  cancelBtn.type = 'button'
  cancelBtn.className = 'lm-ed-btn'
  cancelBtn.textContent = '取消（Esc）'
  const okBtn = document.createElement('button')
  okBtn.type = 'button'
  okBtn.className = 'lm-ed-btn primary'
  okBtn.textContent = '应用公式（Ctrl+Enter）'
  actions.append(cancelBtn, okBtn)
  foot.append(displayLabel, actions)

  const render = (): void => {
    const tex = textarea.value.trim()
    if (!tex) {
      preview.innerHTML = '<span style="opacity:.5;font-size:14px">等待输入 LaTeX 源码</span>'
      status.className = 'lm-ed-katex-error'
      status.textContent = '公式内容为空。'
      return
    }
    try {
      katex.render(tex, preview, {
        throwOnError: true,
        displayMode: displayCheck.checked,
        output: 'html',
      })
      status.className = 'lm-ed-katex-error ok'
      status.textContent = '语法正常，已实时渲染。'
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      status.className = 'lm-ed-katex-error'
      status.textContent = `语法提示：${msg}`
      // 容错渲染，让老师直观看到出错位置
      katex.render(tex, preview, {
        throwOnError: false,
        displayMode: displayCheck.checked,
        output: 'html',
      })
    }
  }

  SNIPPETS.forEach((item) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'lm-ed-btn'
    btn.textContent = item.label
    btn.title = item.insert
    btn.addEventListener('click', () => {
      const start = textarea.selectionStart ?? textarea.value.length
      const end = textarea.selectionEnd ?? start
      const before = textarea.value.slice(0, start)
      const after = textarea.value.slice(end)
      textarea.value = before + item.insert + after
      const caret = start + (item.cursorOffset ?? item.insert.length)
      textarea.focus()
      textarea.setSelectionRange(caret, caret)
      render()
    })
    snippetsBar.appendChild(btn)
  })

  const close = (): void => {
    document.removeEventListener('keydown', onKeyDown, true)
    mask.remove()
  }

  const submit = (): void => {
    const tex = textarea.value.trim()
    if (!tex) {
      textarea.focus()
      return
    }
    opts.onConfirm(tex, displayCheck.checked)
    close()
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      e.stopPropagation()
      submit()
    }
  }

  textarea.addEventListener('input', render)
  displayCheck.addEventListener('change', render)
  closeBtn.addEventListener('click', close)
  cancelBtn.addEventListener('click', close)
  okBtn.addEventListener('click', submit)
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close()
  })
  document.addEventListener('keydown', onKeyDown, true)

  modal.append(head, snippetsBar, split, status, foot)
  mask.appendChild(modal)
  document.body.appendChild(mask)
  render()
  textarea.focus()
  textarea.select()
  return close
}

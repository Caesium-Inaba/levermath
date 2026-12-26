import katex from 'katex'

export type WidgetType = 'reveal' | 'quiz' | 'scoreboard' | 'flip'

export interface RevealItem {
  label: string
  content: string
}

export interface RevealConfig {
  title?: string
  mode: 'toggle' | 'accordion' | 'tabs'
  items: RevealItem[]
}

export interface QuizOption {
  id: string
  text: string
}

export interface QuizConfig {
  title?: string
  multiple: boolean
  prompt: string
  options: QuizOption[]
  correctIds: string[]
  explainOk: string
  explainBad: string
  showAnswerOnWrong: boolean
}

export interface ScoreboardTeam {
  name: string
  color: string
}

export interface ScoreboardConfig {
  title: string
  teams: ScoreboardTeam[]
  steps: number[]
  timerSec?: number
}

export interface FlipConfig {
  frontTitle: string
  frontBody: string
  backTitle: string
  backBody: string
}

export type WidgetConfig = RevealConfig | QuizConfig | ScoreboardConfig | FlipConfig

const widgetCleanups = new WeakMap<HTMLElement, () => void>()

export const WIDGET_LABELS: Record<WidgetType, string> = {
  reveal: '点击揭晓 / 标签切换',
  quiz: '选择题与解析',
  scoreboard: '小组积分大比拼',
  flip: '正反面翻翻卡',
}

export function defaultWidgetConfig(type: WidgetType): WidgetConfig {
  switch (type) {
    case 'reveal':
      return {
        title: '分步提示',
        mode: 'tabs',
        items: [
          { label: '提示一', content: '先看题目条件：$|MF_1|+|MF_2|=2a$。' },
          { label: '提示二', content: '建立直角坐标系，令 $F_1(-c,0)$、$F_2(c,0)$。' },
          { label: '参考结论', content: '标准方程：$$\\frac{x^2}{a^2}+\\frac{y^2}{b^2}=1 \\quad (a>b>0)$$' },
        ],
      }
    case 'quiz':
      return {
        title: '课堂小测',
        multiple: false,
        prompt: '平面内到两定点 $F_1(-3,0)$、$F_2(3,0)$ 的距离之和等于 $6$ 的点的轨迹是？',
        options: [
          { id: 'A', text: '椭圆' },
          { id: 'B', text: '线段 $F_1F_2$' },
          { id: 'C', text: '射线' },
          { id: 'D', text: '圆' },
        ],
        correctIds: ['B'],
        explainOk: '回答正确！这里 $2a = 6 = |F_1F_2|$，没有满足“大于焦距”的条件，所以轨迹是线段 $F_1F_2$。',
        explainBad: '再检查一下焦距：$|F_1F_2| = 6$，比较常数 $2a$ 与 $|F_1F_2|$ 的大小关系。',
        showAnswerOnWrong: true,
      }
    case 'scoreboard':
      return {
        title: '课堂积分大比拼',
        teams: [
          { name: '第 1 组', color: '#2d6cdf' },
          { name: '第 2 组', color: '#c44536' },
          { name: '第 3 组', color: '#2e8540' },
        ],
        steps: [1, 2, -1],
        timerSec: 60,
      }
    case 'flip':
      return {
        frontTitle: '概念卡片 · 点击翻转',
        frontBody: '什么是椭圆的离心率 $e$？它的取值范围是多少？',
        backTitle: '参考答案',
        backBody: '离心率定义为 $e = \\dfrac{c}{a}$，其中 $0 < e < 1$。$e$ 越接近 $1$，椭圆越扁。',
      }
  }
}

export function serializeWidgetConfig(cfg: WidgetConfig): string {
  return JSON.stringify(cfg).replace(/</g, '\\u003c')
}

export function buildWidgetHtml(
  type: WidgetType,
  cfg: WidgetConfig,
  rect?: { left: number; top: number; width: number; height: number },
): string {
  const geo = rect ?? (type === 'flip'
    ? { left: 260, top: 180, width: 760, height: 340 }
    : type === 'scoreboard'
      ? { left: 120, top: 130, width: 1040, height: 420 }
      : { left: 120, top: 130, width: 1040, height: 440 })
  return `<div class="lm-widget" data-widget="${type}" style="left:${geo.left}px;top:${geo.top}px;width:${geo.width}px;height:${geo.height}px"><script type="application/json" class="lm-w-cfg">${serializeWidgetConfig(cfg)}</script></div>`
}

export function readWidgetConfig(el: HTMLElement): WidgetConfig | null {
  const script = el.querySelector<HTMLScriptElement>(':scope > script.lm-w-cfg')
  if (!script?.textContent) return null
  try {
    return JSON.parse(script.textContent) as WidgetConfig
  } catch (error) {
    console.warn('[widgets] 配置 JSON 解析失败：', error)
    return null
  }
}

// 安全渲染纯文本 + $...$ / $$...$$ / \(...\) 数学公式，避免裸写 innerHTML
export function renderRichText(target: HTMLElement, text: string): void {
  target.innerHTML = ''
  const pattern = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\))/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      appendPlainWithBreaks(target, text.slice(last, match.index))
    }
    const token = match[0]
    let tex = ''
    let display = false
    if (token.startsWith('$$')) {
      tex = token.slice(2, -2).trim()
      display = true
    } else if (token.startsWith('\\(')) {
      tex = token.slice(2, -2).trim()
    } else {
      tex = token.slice(1, -1).trim()
    }
    const span = document.createElement(display ? 'div' : 'span')
    try {
      katex.render(tex, span, { throwOnError: false, displayMode: display, output: 'html' })
    } catch {
      span.textContent = token
    }
    target.appendChild(span)
    last = match.index + token.length
  }
  if (last < text.length) {
    appendPlainWithBreaks(target, text.slice(last))
  }
}

function appendPlainWithBreaks(target: HTMLElement, chunk: string): void {
  const lines = chunk.split(/\r?\n/)
  lines.forEach((line, i) => {
    if (i > 0) target.appendChild(document.createElement('br'))
    if (line) target.appendChild(document.createTextNode(line))
  })
}

function mountReveal(view: HTMLElement, cfg: RevealConfig): void {
  const items = Array.isArray(cfg.items) ? cfg.items : []
  const mode = cfg.mode ?? 'tabs'
  const openSet = new Set<number>()
  let activeTab = 0

  const render = (): void => {
    view.innerHTML = ''
    if (cfg.title || mode !== 'tabs') {
      const head = document.createElement('div')
      head.className = 'lm-w-head'
      const title = document.createElement('div')
      title.className = 'lm-w-title'
      title.textContent = cfg.title ?? ''
      head.appendChild(title)
      if (mode !== 'tabs') {
        const reset = document.createElement('button')
        reset.type = 'button'
        reset.className = 'lm-w-mini-btn'
        reset.textContent = '全部收起'
        reset.addEventListener('click', () => {
          openSet.clear()
          render()
        })
        head.appendChild(reset)
      }
      view.appendChild(head)
    }

    if (items.length === 0) return

    if (mode === 'tabs') {
      const bar = document.createElement('div')
      bar.className = 'lm-rev-bar'
      items.forEach((item, idx) => {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = `lm-rev-trigger ${idx === activeTab ? 'on' : ''}`.trim()
        btn.textContent = item.label
        btn.addEventListener('click', () => {
          activeTab = idx
          render()
        })
        bar.appendChild(btn)
      })
      const panel = document.createElement('div')
      panel.className = 'lm-rev-tab-panel'
      renderRichText(panel, items[activeTab]?.content ?? '')
      view.append(bar, panel)
      return
    }

    const list = document.createElement('div')
    list.className = 'lm-rev-list'
    items.forEach((item, idx) => {
      const isOpen = openSet.has(idx)
      const box = document.createElement('div')
      box.className = `lm-rev-item ${isOpen ? 'open' : ''}`.trim()
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'lm-rev-item-btn'
      const labelSpan = document.createElement('span')
      labelSpan.textContent = item.label
      const arrow = document.createElement('span')
      arrow.className = 'lm-rev-arrow'
      arrow.textContent = '▶'
      btn.append(labelSpan, arrow)
      btn.addEventListener('click', () => {
        if (isOpen) {
          openSet.delete(idx)
        } else {
          if (mode === 'accordion') openSet.clear()
          openSet.add(idx)
        }
        render()
      })
      box.appendChild(btn)
      if (isOpen) {
        const body = document.createElement('div')
        body.className = 'lm-rev-body'
        renderRichText(body, item.content)
        box.appendChild(body)
      }
      list.appendChild(box)
    })
    view.appendChild(list)
  }

  render()
}

function mountQuiz(view: HTMLElement, cfg: QuizConfig): void {
  const options = Array.isArray(cfg.options) ? cfg.options : []
  const correctSet = new Set(Array.isArray(cfg.correctIds) ? cfg.correctIds : [])
  const picked = new Set<string>()
  let submitted = false

  const isCorrect = (): boolean =>
    picked.size === correctSet.size && [...picked].every((id) => correctSet.has(id))

  const render = (): void => {
    view.innerHTML = ''
    const card = document.createElement('div')
    card.className = 'lm-quiz-card'

    if (cfg.title) {
      const head = document.createElement('div')
      head.className = 'lm-w-head'
      const title = document.createElement('div')
      title.className = 'lm-w-title'
      title.textContent = cfg.title
      head.appendChild(title)
      card.appendChild(head)
    }

    const prompt = document.createElement('div')
    prompt.className = 'lm-quiz-prompt'
    const badge = document.createElement('span')
    badge.className = 'lm-quiz-badge'
    badge.textContent = cfg.multiple ? '多选' : '单选'
    const promptBody = document.createElement('span')
    renderRichText(promptBody, cfg.prompt ?? '')
    prompt.append(badge, promptBody)
    card.appendChild(prompt)

    const grid = document.createElement('div')
    grid.className = 'lm-quiz-options'
    options.forEach((opt) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'lm-quiz-opt'
      const isPicked = picked.has(opt.id)
      const isRight = correctSet.has(opt.id)
      if (!submitted && isPicked) btn.classList.add('picked')
      if (submitted) {
        btn.disabled = true
        if (isPicked && isRight) btn.classList.add('correct')
        else if (isPicked && !isRight) btn.classList.add('wrong')
        else if (cfg.showAnswerOnWrong && isRight) btn.classList.add('correct')
      }
      const key = document.createElement('span')
      key.className = 'lm-quiz-key'
      key.textContent = submitted && isPicked ? (isRight ? '✓' : '✕') : opt.id
      const text = document.createElement('span')
      renderRichText(text, opt.text)
      btn.append(key, text)
      btn.addEventListener('click', () => {
        if (submitted) return
        if (cfg.multiple) {
          if (picked.has(opt.id)) picked.delete(opt.id)
          else picked.add(opt.id)
        } else {
          picked.clear()
          picked.add(opt.id)
          submitted = true
        }
        render()
      })
      grid.appendChild(btn)
    })
    card.appendChild(grid)

    if (submitted) {
      const ok = isCorrect()
      const fb = document.createElement('div')
      fb.className = `lm-quiz-feedback ${ok ? 'ok' : 'bad'}`
      renderRichText(fb, ok ? (cfg.explainOk || '回答正确！') : (cfg.explainBad || '再想一想。'))
      card.appendChild(fb)
    }

    const foot = document.createElement('div')
    foot.className = 'lm-quiz-foot'
    if (cfg.multiple && !submitted) {
      const submitBtn = document.createElement('button')
      submitBtn.type = 'button'
      submitBtn.className = 'lm-w-mini-btn primary'
      submitBtn.textContent = '提交答案'
      submitBtn.disabled = picked.size === 0
      submitBtn.addEventListener('click', () => {
        submitted = true
        render()
      })
      foot.appendChild(submitBtn)
    }
    if (submitted || picked.size > 0) {
      const resetBtn = document.createElement('button')
      resetBtn.type = 'button'
      resetBtn.className = 'lm-w-mini-btn'
      resetBtn.textContent = '重做'
      resetBtn.addEventListener('click', () => {
        picked.clear()
        submitted = false
        render()
      })
      foot.appendChild(resetBtn)
    }
    card.appendChild(foot)
    view.appendChild(card)
  }

  render()
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function mountScoreboard(view: HTMLElement, cfg: ScoreboardConfig): () => void {
  const teams = Array.isArray(cfg.teams) ? cfg.teams : []
  const steps = Array.isArray(cfg.steps) && cfg.steps.length > 0 ? cfg.steps : [1, -1]
  const scores = teams.map(() => 0)
  const initialTimer = Number(cfg.timerSec ?? 0)
  let remaining = initialTimer
  let timerId = 0

  const stopTimer = (): void => {
    if (timerId) {
      window.clearInterval(timerId)
      timerId = 0
    }
  }

  const render = (): void => {
    view.innerHTML = ''
    const card = document.createElement('div')
    card.className = 'lm-sb-card'

    const head = document.createElement('div')
    head.className = 'lm-w-head'
    const title = document.createElement('div')
    title.className = 'lm-w-title'
    title.textContent = cfg.title || '课堂积分大比拼'
    head.appendChild(title)

    const rightControls = document.createElement('div')
    rightControls.style.display = 'flex'
    rightControls.style.alignItems = 'center'
    rightControls.style.gap = '8px'

    if (initialTimer > 0) {
      const timerBox = document.createElement('div')
      timerBox.className = `lm-sb-timer ${remaining <= 0 ? 'is-done' : ''}`.trim()
      const clock = document.createElement('span')
      clock.className = 'lm-sb-clock'
      clock.textContent = formatClock(remaining)
      const toggleBtn = document.createElement('button')
      toggleBtn.type = 'button'
      toggleBtn.className = 'lm-w-mini-btn primary'
      toggleBtn.textContent = timerId ? '暂停' : '开始'
      toggleBtn.addEventListener('click', () => {
        if (timerId) {
          stopTimer()
          render()
          return
        }
        if (remaining <= 0) remaining = initialTimer
        timerId = window.setInterval(() => {
          remaining = Math.max(0, remaining - 1)
          if (remaining <= 0) stopTimer()
          render()
        }, 1000)
        render()
      })
      const rstTimerBtn = document.createElement('button')
      rstTimerBtn.type = 'button'
      rstTimerBtn.className = 'lm-w-mini-btn'
      rstTimerBtn.textContent = '重置'
      rstTimerBtn.addEventListener('click', () => {
        stopTimer()
        remaining = initialTimer
        render()
      })
      timerBox.append(clock, toggleBtn, rstTimerBtn)
      rightControls.appendChild(timerBox)
    }

    const resetAll = document.createElement('button')
    resetAll.type = 'button'
    resetAll.className = 'lm-w-mini-btn'
    resetAll.textContent = '分数归零'
    resetAll.addEventListener('click', () => {
      scores.fill(0)
      render()
    })
    rightControls.appendChild(resetAll)
    head.appendChild(rightControls)
    card.appendChild(head)

    const maxScore = scores.length > 0 ? Math.max(...scores) : 0
    const minScore = scores.length > 0 ? Math.min(...scores) : 0
    const showLeader = maxScore > minScore

    const grid = document.createElement('div')
    grid.className = 'lm-sb-grid'
    teams.forEach((team, idx) => {
      const isLeader = showLeader && scores[idx] === maxScore
      const box = document.createElement('div')
      box.className = `lm-sb-team ${isLeader ? 'leader' : ''}`.trim()
      box.style.borderTopColor = team.color || 'var(--accent)'

      if (isLeader) {
        const crown = document.createElement('span')
        crown.className = 'lm-sb-lead-tag'
        crown.textContent = '领先'
        box.appendChild(crown)
      }

      const name = document.createElement('div')
      name.className = 'lm-sb-name'
      name.textContent = team.name
      const score = document.createElement('div')
      score.className = 'lm-sb-score'
      score.textContent = String(scores[idx])
      score.style.color = team.color || 'var(--ink)'

      const btns = document.createElement('div')
      btns.className = 'lm-sb-btns'
      steps.forEach((delta) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'lm-sb-step'
        b.textContent = delta > 0 ? `+${delta}` : String(delta)
        b.addEventListener('click', () => {
          scores[idx] += delta
          render()
        })
        btns.appendChild(b)
      })
      box.append(name, score, btns)
      grid.appendChild(box)
    })

    card.appendChild(grid)
    view.appendChild(card)
  }

  render()
  return stopTimer
}

function mountFlip(view: HTMLElement, cfg: FlipConfig): void {
  const scene = document.createElement('button')
  scene.type = 'button'
  scene.className = 'lm-flip-scene'
  const card = document.createElement('div')
  card.className = 'lm-flip-card'

  const front = document.createElement('div')
  front.className = 'lm-flip-face lm-flip-front'
  const fTag = document.createElement('div')
  fTag.className = 'lm-flip-tag'
  fTag.textContent = '正面 · 点击翻转查看背面'
  const fTitle = document.createElement('div')
  fTitle.className = 'lm-flip-title'
  fTitle.textContent = cfg.frontTitle || '正面'
  const fBody = document.createElement('div')
  fBody.className = 'lm-flip-body'
  renderRichText(fBody, cfg.frontBody || '')
  front.append(fTag, fTitle, fBody)

  const back = document.createElement('div')
  back.className = 'lm-flip-face lm-flip-back'
  const bTag = document.createElement('div')
  bTag.className = 'lm-flip-tag'
  bTag.textContent = '背面 · 再次点击翻回正面'
  const bTitle = document.createElement('div')
  bTitle.className = 'lm-flip-title'
  bTitle.textContent = cfg.backTitle || '答案'
  const bBody = document.createElement('div')
  bBody.className = 'lm-flip-body'
  renderRichText(bBody, cfg.backBody || '')
  back.append(bTag, bTitle, bBody)

  card.append(front, back)
  scene.appendChild(card)
  scene.addEventListener('click', () => {
    scene.classList.toggle('flipped')
  })
  view.appendChild(scene)
}

export function unmountWidgets(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-widget]').forEach((el) => {
    const clean = widgetCleanups.get(el)
    if (clean) {
      clean()
      widgetCleanups.delete(el)
    }
    el.querySelectorAll(':scope > .lm-w-view').forEach((n) => n.remove())
  })
}

export function mountWidgets(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-widget]').forEach((el) => {
    const oldClean = widgetCleanups.get(el)
    if (oldClean) {
      oldClean()
      widgetCleanups.delete(el)
    }
    el.querySelectorAll(':scope > .lm-w-view').forEach((n) => n.remove())

    const type = el.dataset.widget as WidgetType | undefined
    const cfg = readWidgetConfig(el)
    if (!type || !cfg) return

    const view = document.createElement('div')
    view.className = 'lm-w-view'
    el.appendChild(view)

    if (type === 'reveal') {
      mountReveal(view, cfg as RevealConfig)
    } else if (type === 'quiz') {
      mountQuiz(view, cfg as QuizConfig)
    } else if (type === 'scoreboard') {
      const cleanup = mountScoreboard(view, cfg as ScoreboardConfig)
      widgetCleanups.set(el, cleanup)
    } else if (type === 'flip') {
      mountFlip(view, cfg as FlipConfig)
    }
  })
}

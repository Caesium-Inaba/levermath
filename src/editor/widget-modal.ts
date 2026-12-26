import {
  WIDGET_LABELS,
  buildWidgetHtml,
  defaultWidgetConfig,
  mountWidgets,
  type FlipConfig,
  type QuizConfig,
  type RevealConfig,
  type ScoreboardConfig,
  type WidgetConfig,
  type WidgetType,
} from '../engine/widgets'

export interface WidgetModalOptions {
  initialType?: WidgetType
  initialConfig?: WidgetConfig
  lockType?: boolean
  previewVars: { bg: string; ink: string; muted: string; grid: string; accent: string }
  onConfirm: (type: WidgetType, config: WidgetConfig) => void
}

const OPTION_KEYS = 'ABCDEFGH'
const TEAM_COLORS = ['#2d6cdf', '#c44536', '#2e8540', '#b7791f', '#7b4397', '#00838f']

function cloneCfg<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T
}

export function openWidgetModal(opts: WidgetModalOptions): () => void {
  let type: WidgetType = opts.initialType ?? 'quiz'
  let cfg: WidgetConfig = opts.initialConfig
    ? cloneCfg(opts.initialConfig)
    : defaultWidgetConfig(type)

  const mask = document.createElement('div')
  mask.className = 'lm-ed-modal-mask'
  mask.dataset.lmRuntime = '1'

  const modal = document.createElement('div')
  modal.className = 'lm-ed-modal'
  modal.style.width = 'min(980px, 96vw)'

  const head = document.createElement('div')
  head.className = 'lm-ed-modal-head'
  const title = document.createElement('h3')
  title.className = 'lm-ed-modal-title'
  title.textContent = opts.lockType ? `编辑小组件 · ${WIDGET_LABELS[type]}` : '插入交互式小组件'
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'lm-ed-btn'
  closeBtn.textContent = '关闭'
  head.append(title, closeBtn)

  const typeBar = document.createElement('div')
  typeBar.className = 'lm-ed-row'
  if (!opts.lockType) {
    (['quiz', 'reveal', 'scoreboard', 'flip'] as WidgetType[]).forEach((t) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = `lm-ed-btn ${t === type ? 'primary' : ''}`.trim()
      b.textContent = WIDGET_LABELS[t]
      b.addEventListener('click', () => {
        type = t
        cfg = defaultWidgetConfig(t)
        syncTypeBtns()
        renderForm()
        renderPreview()
      })
      typeBar.appendChild(b)
    })
  }
  const syncTypeBtns = (): void => {
    Array.from(typeBar.children).forEach((el, idx) => {
      const list: WidgetType[] = ['quiz', 'reveal', 'scoreboard', 'flip']
      el.classList.toggle('primary', list[idx] === type)
    })
  }

  const split = document.createElement('div')
  split.style.display = 'grid'
  split.style.gridTemplateColumns = '1.05fr 1fr'
  split.style.gap = '14px'
  split.style.minHeight = '380px'

  const formWrap = document.createElement('div')
  formWrap.style.display = 'flex'
  formWrap.style.flexDirection = 'column'
  formWrap.style.gap = '8px'
  formWrap.style.maxHeight = '58vh'
  formWrap.style.overflowY = 'auto'
  formWrap.style.paddingRight = '4px'

  const previewWrap = document.createElement('div')
  previewWrap.style.border = '1px solid #35475e'
  previewWrap.style.borderRadius = '8px'
  previewWrap.style.padding = '14px'
  previewWrap.style.display = 'flex'
  previewWrap.style.flexDirection = 'column'
  previewWrap.style.gap = '8px'
  previewWrap.style.background = opts.previewVars.bg
  previewWrap.style.setProperty('--bg', opts.previewVars.bg)
  previewWrap.style.setProperty('--ink', opts.previewVars.ink)
  previewWrap.style.setProperty('--muted', opts.previewVars.muted)
  previewWrap.style.setProperty('--grid', opts.previewVars.grid)
  previewWrap.style.setProperty('--accent', opts.previewVars.accent)

  const previewHint = document.createElement('div')
  previewHint.style.fontSize = '11px'
  previewHint.style.color = opts.previewVars.muted
  previewHint.textContent = '实时预览（可直接点击体验交互；公式用 $...$ 包裹）'
  const previewStage = document.createElement('div')
  previewStage.style.flex = '1'
  previewStage.style.minHeight = '320px'
  previewStage.style.position = 'relative'
  previewWrap.append(previewHint, previewStage)

  split.append(formWrap, previewWrap)

  const makeField = (labelText: string, el: HTMLElement): HTMLElement => {
    const f = document.createElement('div')
    f.className = 'lm-ed-field'
    const l = document.createElement('label')
    l.textContent = labelText
    f.append(l, el)
    return f
  }

  const textInput = (val: string, onChange: (v: string) => void, ph = ''): HTMLInputElement => {
    const inp = document.createElement('input')
    inp.className = 'lm-ed-input'
    inp.value = val
    inp.placeholder = ph
    inp.addEventListener('input', () => {
      onChange(inp.value)
      renderPreview()
    })
    return inp
  }

  const textArea = (val: string, onChange: (v: string) => void, rows = 2): HTMLTextAreaElement => {
    const ta = document.createElement('textarea')
    ta.className = 'lm-ed-textarea'
    ta.rows = rows
    ta.style.minHeight = `${rows * 24 + 14}px`
    ta.value = val
    ta.addEventListener('input', () => {
      onChange(ta.value)
      renderPreview()
    })
    return ta
  }

  const renderPreview = (): void => {
    previewStage.innerHTML = buildWidgetHtml(type, cfg, { left: 0, top: 0, width: 420, height: 320 })
    const node = previewStage.firstElementChild as HTMLElement | null
    if (node) {
      node.style.position = 'relative'
      node.style.width = '100%'
      node.style.height = '100%'
    }
    mountWidgets(previewStage)
  }

  const renderForm = (): void => {
    formWrap.innerHTML = ''

    if (type === 'reveal') {
      const rc = cfg as RevealConfig
      formWrap.appendChild(makeField('组件标题（可选）', textInput(rc.title ?? '', (v) => { rc.title = v })))
      const modeSel = document.createElement('select')
      modeSel.className = 'lm-ed-select'
      modeSel.innerHTML = '<option value="tabs">标签切换（按 A 出 A，按 B 出 B）</option><option value="accordion">手风琴（每次展开一项）</option><option value="toggle">独立折叠（可同时展开多项）</option>'
      modeSel.value = rc.mode
      modeSel.addEventListener('change', () => {
        rc.mode = modeSel.value as RevealConfig['mode']
        renderPreview()
      })
      formWrap.appendChild(makeField('交互模式', modeSel))

      rc.items.forEach((item, idx) => {
        const box = document.createElement('div')
        box.className = 'lm-ed-section'
        const top = document.createElement('div')
        top.className = 'lm-ed-section-title'
        top.textContent = `触发项 #${idx + 1}`
        const del = document.createElement('button')
        del.type = 'button'
        del.className = 'lm-ed-btn danger'
        del.textContent = '删除'
        del.disabled = rc.items.length <= 1
        del.addEventListener('click', () => {
          rc.items.splice(idx, 1)
          renderForm()
          renderPreview()
        })
        top.appendChild(del)
        box.append(
          top,
          makeField('按钮名称', textInput(item.label, (v) => { item.label = v })),
          makeField('揭晓内容（支持 $...$ 与 $$...$$ 公式）', textArea(item.content, (v) => { item.content = v }, 2)),
        )
        formWrap.appendChild(box)
      })
      const add = document.createElement('button')
      add.type = 'button'
      add.className = 'lm-ed-btn'
      add.textContent = '+ 添加触发项'
      add.addEventListener('click', () => {
        rc.items.push({ label: `提示 ${rc.items.length + 1}`, content: '在这里填入要揭晓的内容。' })
        renderForm()
        renderPreview()
      })
      formWrap.appendChild(add)
      return
    }

    if (type === 'quiz') {
      const qc = cfg as QuizConfig
      formWrap.appendChild(makeField('标题（可选）', textInput(qc.title ?? '', (v) => { qc.title = v })))
      const chkRow = document.createElement('div')
      chkRow.className = 'lm-ed-row'
      const multiLabel = document.createElement('label')
      multiLabel.className = 'lm-ed-check'
      const multiChk = document.createElement('input')
      multiChk.type = 'checkbox'
      multiChk.checked = qc.multiple
      multiChk.addEventListener('change', () => {
        qc.multiple = multiChk.checked
        if (!qc.multiple && qc.correctIds.length > 1) qc.correctIds = [qc.correctIds[0]]
        renderForm()
        renderPreview()
      })
      multiLabel.append(multiChk, document.createTextNode('多选题'))

      const showAnsLabel = document.createElement('label')
      showAnsLabel.className = 'lm-ed-check'
      const showAnsChk = document.createElement('input')
      showAnsChk.type = 'checkbox'
      showAnsChk.checked = qc.showAnswerOnWrong
      showAnsChk.addEventListener('change', () => {
        qc.showAnswerOnWrong = showAnsChk.checked
        renderPreview()
      })
      showAnsLabel.append(showAnsChk, document.createTextNode('答错时标出正确答案'))
      chkRow.append(multiLabel, showAnsLabel)
      formWrap.appendChild(chkRow)

      formWrap.appendChild(makeField('题干（支持 $...$ 公式）', textArea(qc.prompt, (v) => { qc.prompt = v }, 2)))

      const optsBox = document.createElement('div')
      optsBox.className = 'lm-ed-section'
      const ot = document.createElement('div')
      ot.className = 'lm-ed-section-title'
      ot.textContent = '选项（勾选正确项）'
      optsBox.appendChild(ot)
      qc.options.forEach((opt, idx) => {
        const row = document.createElement('div')
        row.className = 'lm-ed-row'
        const rightChk = document.createElement('input')
        rightChk.type = qc.multiple ? 'checkbox' : 'radio'
        rightChk.name = 'lm-quiz-correct'
        rightChk.checked = qc.correctIds.includes(opt.id)
        rightChk.addEventListener('change', () => {
          if (qc.multiple) {
            if (rightChk.checked) {
              if (!qc.correctIds.includes(opt.id)) qc.correctIds.push(opt.id)
            } else {
              qc.correctIds = qc.correctIds.filter((id) => id !== opt.id)
            }
          } else {
            qc.correctIds = [opt.id]
          }
          renderPreview()
        })
        const keyBadge = document.createElement('span')
        keyBadge.style.width = '18px'
        keyBadge.style.fontWeight = '700'
        keyBadge.textContent = opt.id
        const inp = textInput(opt.text, (v) => { opt.text = v })
        const del = document.createElement('button')
        del.type = 'button'
        del.className = 'lm-ed-btn danger'
        del.textContent = '×'
        del.disabled = qc.options.length <= 2
        del.addEventListener('click', () => {
          qc.options.splice(idx, 1)
          qc.options.forEach((o, i) => { o.id = OPTION_KEYS[i] ?? String(i + 1) })
          qc.correctIds = qc.correctIds.filter((id) => qc.options.some((o) => o.id === id))
          if (qc.correctIds.length === 0 && qc.options[0]) qc.correctIds = [qc.options[0].id]
          renderForm()
          renderPreview()
        })
        row.append(rightChk, keyBadge, inp, del)
        optsBox.appendChild(row)
      })
      if (qc.options.length < 6) {
        const addOpt = document.createElement('button')
        addOpt.type = 'button'
        addOpt.className = 'lm-ed-btn'
        addOpt.textContent = '+ 添加选项'
        addOpt.addEventListener('click', () => {
          const nextId = OPTION_KEYS[qc.options.length] ?? String(qc.options.length + 1)
          qc.options.push({ id: nextId, text: `选项 ${nextId}` })
          renderForm()
          renderPreview()
        })
        optsBox.appendChild(addOpt)
      }
      formWrap.appendChild(optsBox)

      formWrap.appendChild(makeField('答对解析', textArea(qc.explainOk, (v) => { qc.explainOk = v }, 2)))
      formWrap.appendChild(makeField('答错提示 / 解析', textArea(qc.explainBad, (v) => { qc.explainBad = v }, 2)))
      return
    }

    if (type === 'scoreboard') {
      const sc = cfg as ScoreboardConfig
      formWrap.appendChild(makeField('计分板标题', textInput(sc.title, (v) => { sc.title = v })))
      const timerIn = document.createElement('input')
      timerIn.type = 'number'
      timerIn.min = '0'
      timerIn.className = 'lm-ed-input'
      timerIn.value = String(sc.timerSec ?? 0)
      timerIn.addEventListener('change', () => {
        sc.timerSec = Math.max(0, Number(timerIn.value) || 0)
        renderPreview()
      })
      const stepsIn = textInput(sc.steps.join(', '), (v) => {
        const parsed = v.split(/[,\s，]+/).map(Number).filter((n) => Number.isFinite(n) && n !== 0)
        if (parsed.length > 0) sc.steps = parsed
      }, '例如 1, 2, -1')
      const grid2 = document.createElement('div')
      grid2.className = 'lm-ed-grid-2'
      grid2.append(makeField('倒计时秒数（0=不显示）', timerIn), makeField('分值按钮', stepsIn))
      formWrap.appendChild(grid2)

      const tBox = document.createElement('div')
      tBox.className = 'lm-ed-section'
      const tt = document.createElement('div')
      tt.className = 'lm-ed-section-title'
      tt.textContent = '参赛队伍（最多 6 队）'
      tBox.appendChild(tt)
      sc.teams.forEach((team, idx) => {
        const row = document.createElement('div')
        row.className = 'lm-ed-row'
        const col = document.createElement('input')
        col.type = 'color'
        col.className = 'lm-ed-input'
        col.style.width = '40px'
        col.style.height = '28px'
        col.style.padding = '2px'
        col.value = team.color
        col.addEventListener('change', () => {
          team.color = col.value
          renderPreview()
        })
        const name = textInput(team.name, (v) => { team.name = v })
        const del = document.createElement('button')
        del.type = 'button'
        del.className = 'lm-ed-btn danger'
        del.textContent = '×'
        del.disabled = sc.teams.length <= 2
        del.addEventListener('click', () => {
          sc.teams.splice(idx, 1)
          renderForm()
          renderPreview()
        })
        row.append(col, name, del)
        tBox.appendChild(row)
      })
      if (sc.teams.length < 6) {
        const addT = document.createElement('button')
        addT.type = 'button'
        addT.className = 'lm-ed-btn'
        addT.textContent = '+ 添加队伍'
        addT.addEventListener('click', () => {
          sc.teams.push({
            name: `第 ${sc.teams.length + 1} 组`,
            color: TEAM_COLORS[sc.teams.length % TEAM_COLORS.length],
          })
          renderForm()
          renderPreview()
        })
        tBox.appendChild(addT)
      }
      formWrap.appendChild(tBox)
      return
    }

    const fc = cfg as FlipConfig
    formWrap.appendChild(makeField('正面标题', textInput(fc.frontTitle, (v) => { fc.frontTitle = v })))
    formWrap.appendChild(makeField('正面内容（支持 $...$ 公式）', textArea(fc.frontBody, (v) => { fc.frontBody = v }, 3)))
    formWrap.appendChild(makeField('背面标题', textInput(fc.backTitle, (v) => { fc.backTitle = v })))
    formWrap.appendChild(makeField('背面内容（支持 $...$ 公式）', textArea(fc.backBody, (v) => { fc.backBody = v }, 3)))
  }

  const foot = document.createElement('div')
  foot.className = 'lm-ed-modal-foot'
  const tip = document.createElement('span')
  tip.className = 'lm-ed-hint'
  tip.textContent = '导出 HTML 时仅保存配置 JSON，重新打开后自动恢复干净初始状态。'
  const actions = document.createElement('div')
  actions.className = 'lm-ed-row'
  const cancelBtn = document.createElement('button')
  cancelBtn.type = 'button'
  cancelBtn.className = 'lm-ed-btn'
  cancelBtn.textContent = '取消'
  const okBtn = document.createElement('button')
  okBtn.type = 'button'
  okBtn.className = 'lm-ed-btn primary'
  okBtn.textContent = opts.lockType ? '保存修改' : '插入到当前帧'
  actions.append(cancelBtn, okBtn)
  foot.append(tip, actions)

  const close = (): void => {
    document.removeEventListener('keydown', onKey, true)
    mask.remove()
  }

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }

  closeBtn.addEventListener('click', close)
  cancelBtn.addEventListener('click', close)
  okBtn.addEventListener('click', () => {
    opts.onConfirm(type, cloneCfg(cfg))
    close()
  })
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close()
  })
  document.addEventListener('keydown', onKey, true)

  modal.append(head)
  if (!opts.lockType) modal.append(typeBar)
  modal.append(split, foot)
  mask.appendChild(modal)
  document.body.appendChild(mask)

  renderForm()
  renderPreview()
  return close
}

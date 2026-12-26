import 'katex/dist/katex.min.css'
import './jxg-editor.css'
import { mountJxgScene, type MountedJxgScene } from '../../engine/jxg-scene'
import { compileMathExpr } from './expr'
import {
  defaultJxgScene,
  exportJxgHtmlSnippet,
  exportJxgJsSnippet,
  parseJxgScene,
  type JxgObjectSpec,
  type JxgObjectType,
  type JxgScene,
} from './schema'

export type JxgTool =
  | 'select'
  | 'point'
  | 'midpoint'
  | 'segment'
  | 'line'
  | 'circle'
  | 'perp'
  | 'parallel'
  | 'perpbisector'
  | 'intersection'
  | 'polygon'
  | 'angle'
  | 'slider'
  | 'functiongraph'
  | 'text'

export interface JxgEditorOptions {
  initialScene?: JxgScene
  embedded?: boolean
  onApply?: (scene: JxgScene) => void
  onCancel?: () => void
}

export interface JxgEditorHandle {
  getScene(): JxgScene
  destroy(): void
}

const TOOL_ITEMS: Array<[JxgTool, string]> = [
  ['select', '选择'],
  ['point', '点'],
  ['midpoint', '中点'],
  ['segment', '线段'],
  ['line', '直线'],
  ['circle', '圆'],
  ['perp', '垂线'],
  ['parallel', '平行'],
  ['perpbisector', '中垂'],
  ['intersection', '交点'],
  ['polygon', '多边'],
  ['angle', '角'],
  ['slider', '滑块'],
  ['functiongraph', '函数'],
  ['text', '文本'],
]

const TYPE_LABEL: Record<JxgObjectType, string> = {
  point: '点',
  midpoint: '中点',
  segment: '线段',
  line: '直线',
  circle: '圆',
  perp: '垂线',
  parallel: '平行线',
  perpbisector: '中垂线',
  intersection: '交点',
  slider: '滑块',
  functiongraph: '函数',
  polygon: '多边形',
  angle: '角',
  text: '文本',
}

const POINT_TYPES = new Set<JxgObjectType>(['point', 'midpoint', 'intersection'])
const LINE_TYPES = new Set<JxgObjectType>(['segment', 'line', 'perp', 'parallel', 'perpbisector', 'circle'])

function cloneScene(s: JxgScene): JxgScene {
  return JSON.parse(JSON.stringify(s)) as JxgScene
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function toolHint(tool: JxgTool, picks: string[]): string {
  switch (tool) {
    case 'select':
      return '拖动自由点或滑块验证几何随动；点击对象查看/编辑属性。'
    case 'point':
      return '点击画板空白处放置新点。'
    case 'midpoint':
      return picks.length === 0 ? '中点：请点选第 1 个点。' : `中点：已选 ${picks[0]}，请点选第 2 个点。`
    case 'segment':
      return picks.length === 0 ? '线段：请点选起点。' : `线段：已选 ${picks[0]}，请点选终点。`
    case 'line':
      return picks.length === 0 ? '直线：请点选第 1 个点。' : `直线：已选 ${picks[0]}，请点选第 2 个点。`
    case 'circle':
      return picks.length === 0 ? '圆：请点选圆心点。' : `圆：圆心 ${picks[0]}，请点选圆上一点。`
    case 'perp':
      return picks.length === 0 ? '垂线：请先点选一条线，再点一个点。' : `垂线：已选线 ${picks[0]}，请点选经过的点。`
    case 'parallel':
      return picks.length === 0 ? '平行线：请先点选一条线，再点一个点。' : `平行线：已选线 ${picks[0]}，请点选经过的点。`
    case 'perpbisector':
      return picks.length === 0 ? '垂直平分线：请点选第 1 个点。' : `垂直平分线：已选 ${picks[0]}，请点选第 2 个点。`
    case 'intersection':
      return picks.length === 0 ? '交点：请点选第 1 条线或圆。' : `交点：已选 ${picks[0]}，请点选第 2 条线或圆。`
    case 'polygon':
      return picks.length === 0 ? '多边形：依次点选 3 个及以上顶点。' : `多边形：已选 ${picks.join('、')}，点“完成多边形”生成。`
    case 'angle':
      return `角：按“边点 → 顶点 → 边点”顺序点选（当前已选 ${picks.length}/3）。`
    case 'slider':
      return '点击画板放置数值滑块（可用于函数表达式参数，如 a*x^2）。'
    case 'functiongraph':
      return '将在右侧创建函数图像，可引用已创建的滑块参数实时变化。'
    case 'text':
      return '点击画板放置 LaTeX 标注文本。'
  }
}

export function mountJxgEditor(container: HTMLElement, opts: JxgEditorOptions = {}): JxgEditorHandle {
  let scene: JxgScene = opts.initialScene ? cloneScene(opts.initialScene) : defaultJxgScene()
  let tool: JxgTool = 'select'
  let picks: string[] = []
  let selectedId: string | null = null
  let statusText = toolHint('select', [])
  let statusError = false
  let mounted: MountedJxgScene | null = null
  let lastObjDownAt = 0

  let history: JxgScene[] = [cloneScene(scene)]
  let historyPos = 0

  const shell = document.createElement('div')
  shell.className = 'lm-jxg-shell'

  const bar = document.createElement('div')
  bar.className = 'lm-jxg-bar'
  const brand = document.createElement('span')
  brand.className = 'lm-jxg-brand'
  brand.textContent = 'JSXGraph'
  bar.appendChild(brand)

  const toolButtons = new Map<JxgTool, HTMLButtonElement>()
  TOOL_ITEMS.forEach(([key, label]) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'lm-jxg-btn'
    b.textContent = label
    b.addEventListener('click', () => setTool(key))
    toolButtons.set(key, b)
    bar.appendChild(b)
  })

  const sep1 = document.createElement('span')
  sep1.className = 'lm-jxg-sep'
  const undoBtn = document.createElement('button')
  undoBtn.type = 'button'
  undoBtn.className = 'lm-jxg-btn'
  undoBtn.textContent = '撤销'
  undoBtn.addEventListener('click', () => applyUndoRedo(-1))
  const redoBtn = document.createElement('button')
  redoBtn.type = 'button'
  redoBtn.className = 'lm-jxg-btn'
  redoBtn.textContent = '重做'
  redoBtn.addEventListener('click', () => applyUndoRedo(1))
  bar.append(sep1, undoBtn, redoBtn)

  const spacer = document.createElement('span')
  spacer.className = 'lm-jxg-spacer'
  bar.appendChild(spacer)

  const finishPolyBtn = document.createElement('button')
  finishPolyBtn.type = 'button'
  finishPolyBtn.className = 'lm-jxg-btn active'
  finishPolyBtn.textContent = '完成多边形'
  finishPolyBtn.hidden = true
  finishPolyBtn.addEventListener('click', () => {
    if (picks.length >= 3) {
      const id = nextId('poly')
      pushScene((s) => {
        s.objects.push({ id, type: 'polygon', points: picks.slice(), color: '#2b5fa8', fillOpacity: 0.14 })
      }, id)
      setStatus(`已创建多边形 ${id}`, false)
    } else {
      setStatus('多边形至少需要 3 个顶点。', true)
    }
    picks = []
    syncUi()
  })
  bar.appendChild(finishPolyBtn)

  const copyHtmlBtn = document.createElement('button')
  copyHtmlBtn.type = 'button'
  copyHtmlBtn.className = 'lm-jxg-btn'
  copyHtmlBtn.textContent = 'HTML'
  copyHtmlBtn.title = '复制 <div data-jxg-scene> HTML 片段'
  copyHtmlBtn.addEventListener('click', () => copyText(exportJxgHtmlSnippet(scene), '已复制 <div data-jxg-scene> 片段'))

  const copyJsBtn = document.createElement('button')
  copyJsBtn.type = 'button'
  copyJsBtn.className = 'lm-jxg-btn'
  copyJsBtn.textContent = 'JS'
  copyJsBtn.title = '复制 JSXGraph JS 构造代码'
  copyJsBtn.addEventListener('click', () => copyText(exportJxgJsSnippet(scene), '已复制 JSXGraph JS 构造代码'))

  const expJsonBtn = document.createElement('button')
  expJsonBtn.type = 'button'
  expJsonBtn.className = 'lm-jxg-btn'
  expJsonBtn.textContent = '导出'
  expJsonBtn.title = '导出 jxg-scene.json'
  expJsonBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'jxg-scene.json'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setStatus('已导出 jxg-scene.json', false)
  })

  const impJsonBtn = document.createElement('button')
  impJsonBtn.type = 'button'
  impJsonBtn.className = 'lm-jxg-btn'
  impJsonBtn.textContent = '导入'
  impJsonBtn.title = '导入 jxg-scene.json'
  impJsonBtn.addEventListener('click', () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const parsed = parseJxgScene(JSON.parse(String(reader.result ?? '')))
          if (!parsed) {
            setStatus('JSON 不是合法的 JxgScene（需要 version: 1）。', true)
            return
          }
          scene = parsed
          selectedId = null
          picks = []
          recordHistory()
          remountBoard()
          syncSide()
          setStatus('已导入几何场景 JSON', false)
        } catch {
          setStatus('无法解析 JSON 文件。', true)
        }
      }
      reader.readAsText(file, 'utf-8')
    })
    input.click()
  })

  bar.append(impJsonBtn, expJsonBtn, copyHtmlBtn, copyJsBtn)

  if (opts.embedded) {
    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'lm-jxg-btn'
    cancelBtn.textContent = '取消'
    cancelBtn.addEventListener('click', () => opts.onCancel?.())
    const applyBtn = document.createElement('button')
    applyBtn.type = 'button'
    applyBtn.className = 'lm-jxg-btn primary'
    applyBtn.textContent = '应用到课件'
    applyBtn.addEventListener('click', () => opts.onApply?.(cloneScene(scene)))
    bar.append(cancelBtn, applyBtn)
  }

  const body = document.createElement('div')
  body.className = 'lm-jxg-body'

  const stageCol = document.createElement('div')
  stageCol.className = 'lm-jxg-stage-col'
  const boardWrap = document.createElement('div')
  boardWrap.className = 'lm-jxg-board-wrap'
  const boardEl = document.createElement('div')
  boardEl.className = 'lm-jxg-board-el'
  boardWrap.appendChild(boardEl)

  const statusBar = document.createElement('div')
  statusBar.className = 'lm-jxg-status'
  const statusSpan = document.createElement('span')
  const countSpan = document.createElement('span')
  statusBar.append(statusSpan, countSpan)
  stageCol.append(boardWrap, statusBar)

  const side = document.createElement('aside')
  side.className = 'lm-jxg-side'

  body.append(stageCol, side)
  shell.append(bar, body)
  container.innerHTML = ''
  container.appendChild(shell)

  const copyText = (text: string, okMsg: string): void => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(
        () => setStatus(okMsg, false),
        () => setStatus('剪贴板写入失败，请改用“导出JSON”。', true),
      )
      return
    }
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
    setStatus(okMsg, false)
  }

  const setStatus = (msg: string, isErr: boolean): void => {
    statusText = msg
    statusError = isErr
    statusSpan.textContent = statusText
    statusBar.classList.toggle('error', statusError)
  }

  const nextId = (prefix: string): string => {
    const used = new Set(scene.objects.map((o) => o.id))
    if (prefix === 'pt') {
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
      for (const ch of letters) {
        if (!used.has(ch)) return ch
      }
    }
    let k = 1
    while (used.has(`${prefix}${k}`)) k++
    return `${prefix}${k}`
  }

  const recordHistory = (): void => {
    history = history.slice(0, historyPos + 1)
    history.push(cloneScene(scene))
    if (history.length > 50) history.shift()
    historyPos = history.length - 1
    undoBtn.disabled = historyPos <= 0
    redoBtn.disabled = historyPos >= history.length - 1
  }

  const pushScene = (mutator: (s: JxgScene) => void, nextSel: string | null = selectedId): void => {
    mutator(scene)
    selectedId = nextSel
    recordHistory()
    remountBoard()
    syncSide()
    syncUi()
  }

  const applyUndoRedo = (delta: number): void => {
    const target = historyPos + delta
    if (target < 0 || target >= history.length) return
    historyPos = target
    scene = cloneScene(history[historyPos])
    selectedId = null
    picks = []
    remountBoard()
    syncSide()
    syncUi()
    setStatus(delta < 0 ? '已撤销' : '已重做', false)
  }

  const findObj = (id: string): JxgObjectSpec | undefined => scene.objects.find((o) => o.id === id)

  const handleObjectPick = (id: string): void => {
    const obj = findObj(id)
    if (!obj) return
    lastObjDownAt = Date.now()

    if (tool === 'select') {
      selectedId = id
      syncSide()
      return
    }

    if (['midpoint', 'segment', 'line', 'circle', 'perpbisector'].includes(tool)) {
      if (!POINT_TYPES.has(obj.type)) {
        setStatus(`请点选“点”类型对象（${obj.id} 不是点）。`, true)
        return
      }
      picks.push(id)
      if (picks.length < 2) {
        setStatus(toolHint(tool, picks), false)
        syncSide()
        return
      }
      const [a, b] = picks
      picks = []
      if (a === b) {
        setStatus('请点选两个不同的点。', true)
        return
      }
      if (tool === 'midpoint') {
        const nid = nextId('M')
        pushScene((s) => s.objects.push({ id: nid, type: 'midpoint', name: nid, a, b, color: '#2e8540', showLabel: true }), nid)
      } else if (tool === 'segment') {
        const nid = nextId('s')
        pushScene((s) => s.objects.push({ id: nid, type: 'segment', a, b, color: '#2b5fa8', strokeWidth: 2.4 }), nid)
      } else if (tool === 'line') {
        const nid = nextId('l')
        pushScene((s) => s.objects.push({ id: nid, type: 'line', a, b, color: '#4a443d', strokeWidth: 1.8 }), nid)
      } else if (tool === 'circle') {
        const nid = nextId('c')
        pushScene((s) => s.objects.push({ id: nid, type: 'circle', center: a, through: b, color: '#b5342a', strokeWidth: 2 }), nid)
      } else if (tool === 'perpbisector') {
        const nid = nextId('pb')
        pushScene((s) => s.objects.push({ id: nid, type: 'perpbisector', a, b, color: '#a98342', dash: 1, strokeWidth: 1.8 }), nid)
      }
      setStatus(`已创建 ${selectedId}`, false)
      return
    }

    if (tool === 'perp' || tool === 'parallel') {
      if (picks.length === 0) {
        if (!LINE_TYPES.has(obj.type) || obj.type === 'circle') {
          setStatus('第 1 步请先点选一条直线、线段或垂线。', true)
          return
        }
        picks.push(id)
        setStatus(toolHint(tool, picks), false)
        syncSide()
        return
      }
      if (!POINT_TYPES.has(obj.type)) {
        setStatus('第 2 步请点选一个点。', true)
        return
      }
      const lineId = picks[0]
      picks = []
      const nid = nextId(tool === 'perp' ? 'p' : 'pl')
      pushScene((s) => {
        s.objects.push({ id: nid, type: tool as 'perp' | 'parallel', line: lineId, point: id, color: '#7b4397', dash: 1 })
      }, nid)
      setStatus(`已创建 ${nid}`, false)
      return
    }

    if (tool === 'intersection') {
      if (!LINE_TYPES.has(obj.type)) {
        setStatus('请点选两条直线、线段或圆。', true)
        return
      }
      picks.push(id)
      if (picks.length < 2) {
        setStatus(toolHint(tool, picks), false)
        syncSide()
        return
      }
      const [o1, o2] = picks
      picks = []
      if (o1 === o2) {
        setStatus('请点选两条不同的线或圆。', true)
        return
      }
      const nid = nextId('I')
      pushScene((s) => s.objects.push({ id: nid, type: 'intersection', name: nid, o1, o2, index: 0, color: '#d45a28', showLabel: true }), nid)
      setStatus(`已创建交点 ${nid}`, false)
      return
    }

    if (tool === 'polygon') {
      if (!POINT_TYPES.has(obj.type)) {
        setStatus('多边形顶点必须是点。', true)
        return
      }
      if (!picks.includes(id)) picks.push(id)
      setStatus(toolHint(tool, picks), false)
      syncSide()
      return
    }

    if (tool === 'angle') {
      if (!POINT_TYPES.has(obj.type)) {
        setStatus('请依次点选 3 个点。', true)
        return
      }
      picks.push(id)
      if (picks.length < 3) {
        setStatus(toolHint(tool, picks), false)
        syncSide()
        return
      }
      const [a, vertex, b] = picks
      picks = []
      const nid = nextId('ang')
      pushScene((s) => s.objects.push({ id: nid, type: 'angle', a, vertex, b, color: '#a98342', label: '' }), nid)
      setStatus(`已创建角 ${nid}`, false)
    }
  }

  const handleBoardDown = (evt: MouseEvent): void => {
    if (!mounted) return
    if (Date.now() - lastObjDownAt < 90) return
    if (tool !== 'point' && tool !== 'slider' && tool !== 'text') return
    const coords = mounted.board.getUsrCoordsOfMouse(evt) as [number, number]
    if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return
    const x = round2(coords[0])
    const y = round2(coords[1])

    if (tool === 'point') {
      const nid = nextId('pt')
      pushScene((s) => s.objects.push({ id: nid, type: 'point', name: nid, x, y, color: '#b5342a', showLabel: true }), nid)
      setStatus(`已放置点 ${nid}(${x}, ${y})`, false)
    } else if (tool === 'slider') {
      const usedNames = new Set(scene.objects.filter((o) => o.type === 'slider').map((o) => o.name))
      const name = ['a', 'b', 'c', 'k', 'm', 'n'].find((c) => !usedNames.has(c)) ?? `k${usedNames.size + 1}`
      const nid = nextId('sl')
      pushScene((s) => s.objects.push({ id: nid, type: 'slider', name, min: -5, max: 5, initial: 1, snap: 0.1, x, y, width: 3.5, color: '#20206e' }), nid)
      setStatus(`已放置滑块 ${name}，可在函数表达式里直接使用`, false)
    } else if (tool === 'text') {
      const nid = nextId('t')
      pushScene((s) => s.objects.push({ id: nid, type: 'text', x, y, tex: 'f(x)=ax^2', color: '#211e1b', fontSize: 18 }), nid)
      setStatus('已放置公式文本，可在右侧修改 LaTeX', false)
    }
  }

  const setTool = (next: JxgTool): void => {
    tool = next
    picks = []
    if (next === 'functiongraph') {
      const hasA = scene.objects.some((o) => o.type === 'slider' && o.name === 'a')
      const expr = hasA ? 'a*x^2' : 'x^2 - 1'
      const nid = nextId('f')
      pushScene((s) => s.objects.push({ id: nid, type: 'functiongraph', expr, color: '#2b5fa8', strokeWidth: 2.5 }), nid)
      tool = 'select'
      setStatus(`已添加函数 y = ${expr}，可在右侧修改表达式`, false)
      syncUi()
      return
    }
    setStatus(toolHint(tool, picks), false)
    syncUi()
    syncSide()
  }

  const syncUi = (): void => {
    toolButtons.forEach((btn, key) => btn.classList.toggle('active', key === tool))
    finishPolyBtn.hidden = tool !== 'polygon'
    undoBtn.disabled = historyPos <= 0
    redoBtn.disabled = historyPos >= history.length - 1
    statusSpan.textContent = statusText
    statusBar.classList.toggle('error', statusError)
    countSpan.textContent = `对象：${scene.objects.length}`
  }

  const remountBoard = (): void => {
    mounted?.destroy()
    boardEl.innerHTML = ''
    mounted = mountJxgScene(boardEl, scene, {
      onPointDrag: (id, x, y) => {
        const obj = findObj(id)
        if (obj && (obj.type === 'point' || obj.type === 'text')) {
          obj.x = round2(x)
          obj.y = round2(y)
        }
      },
      onSelectObject: (id) => handleObjectPick(id),
    })
    mounted.board.on('down', handleBoardDown)
    // 拖拽结束后把最新坐标同步进属性栏与撤销栈
    mounted.board.on('up', () => {
      if (tool === 'select') syncSide()
    })
  }

  const makeField = (labelText: string, el: HTMLElement): HTMLElement => {
    const f = document.createElement('div')
    f.className = 'lm-jxg-field'
    const l = document.createElement('label')
    l.textContent = labelText
    f.append(l, el)
    return f
  }

  const syncSide = (): void => {
    side.innerHTML = ''

    // 视图设置卡
    const viewCard = document.createElement('div')
    viewCard.className = 'lm-jxg-card'
    const vt = document.createElement('div')
    vt.className = 'lm-jxg-card-title'
    vt.textContent = '画板视野'
    viewCard.appendChild(vt)

    const bbGrid = document.createElement('div')
    bbGrid.className = 'lm-jxg-grid-4'
    ;(['x左', 'y上', 'x右', 'y下'] as const).forEach((lbl, i) => {
      const inp = document.createElement('input')
      inp.type = 'number'
      inp.className = 'lm-jxg-input'
      inp.value = String(scene.boundingbox[i])
      inp.addEventListener('change', () => {
        const v = Number(inp.value)
        if (Number.isFinite(v)) {
          pushScene((s) => { s.boundingbox[i] = v })
        }
      })
      bbGrid.appendChild(makeField(lbl, inp))
    })
    viewCard.appendChild(bbGrid)

    const toggles = document.createElement('div')
    toggles.className = 'lm-jxg-row'
    ;([
      ['坐标轴', 'axis'],
      ['网格', 'grid'],
      ['等比', 'keepaspectratio'],
    ] as const).forEach(([lbl, key]) => {
      const lab = document.createElement('label')
      lab.className = 'lm-jxg-check'
      const chk = document.createElement('input')
      chk.type = 'checkbox'
      chk.checked = scene[key]
      chk.addEventListener('change', () => pushScene((s) => { s[key] = chk.checked }))
      lab.append(chk, document.createTextNode(lbl))
      toggles.appendChild(lab)
    })
    viewCard.appendChild(toggles)
    side.appendChild(viewCard)

    // 对象列表卡
    const listCard = document.createElement('div')
    listCard.className = 'lm-jxg-card'
    const lt = document.createElement('div')
    lt.className = 'lm-jxg-card-title'
    lt.textContent = `对象列表（${scene.objects.length}）`
    listCard.appendChild(lt)
    const list = document.createElement('div')
    list.className = 'lm-jxg-list'
    scene.objects.forEach((obj) => {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'lm-jxg-obj-item'
      if (obj.id === selectedId) item.classList.add('sel')
      if (picks.includes(obj.id)) item.classList.add('pick')
      const left = document.createElement('span')
      const dot = document.createElement('span')
      dot.className = 'lm-jxg-dot'
      dot.style.background = obj.color ?? '#20206e'
      const summary = obj.type === 'functiongraph' ? obj.expr : (obj.name || obj.id)
      left.append(dot, document.createTextNode(`${TYPE_LABEL[obj.type]} · ${summary}`))
      const right = document.createElement('span')
      right.style.opacity = '0.55'
      right.textContent = obj.id
      item.append(left, right)
      item.addEventListener('click', () => handleObjectPick(obj.id))
      list.appendChild(item)
    })
    listCard.appendChild(list)
    side.appendChild(listCard)

    // 选中对象属性卡
    if (!selectedId) return
    const obj = findObj(selectedId)
    if (!obj) return
    const propCard = document.createElement('div')
    propCard.className = 'lm-jxg-card'
    const pt = document.createElement('div')
    pt.className = 'lm-jxg-card-title'
    pt.textContent = `属性 · ${TYPE_LABEL[obj.type]} (${obj.id})`
    const delBtn = document.createElement('button')
    delBtn.type = 'button'
    delBtn.className = 'lm-jxg-btn danger'
    delBtn.textContent = '删除'
    delBtn.addEventListener('click', () => {
      const targetId = obj.id
      pushScene((s) => {
        s.objects = s.objects.filter((o) => {
          if (o.id === targetId) return false
          // 级联清理依赖它的构造对象
          const raw = JSON.stringify(o)
          return !raw.includes(`"${targetId}"`)
        })
      }, null)
      setStatus(`已删除 ${targetId}（及其依赖对象）`, false)
    })
    pt.appendChild(delBtn)
    propCard.appendChild(pt)

    const colInp = document.createElement('input')
    colInp.type = 'color'
    colInp.className = 'lm-jxg-input'
    colInp.style.height = '28px'
    colInp.value = obj.color ?? '#20206e'
    colInp.addEventListener('change', () => pushScene(() => { obj.color = colInp.value }))
    const nameInp = document.createElement('input')
    nameInp.className = 'lm-jxg-input'
    nameInp.value = obj.name ?? ''
    nameInp.addEventListener('change', () => pushScene(() => { obj.name = nameInp.value.trim() || undefined }))
    const g2 = document.createElement('div')
    g2.className = 'lm-jxg-grid-2'
    g2.append(makeField('标签/名称', nameInp), makeField('颜色', colInp))
    propCard.appendChild(g2)

    if (obj.type === 'point' || obj.type === 'text') {
      const xg = document.createElement('div')
      xg.className = 'lm-jxg-grid-2'
      const xi = document.createElement('input')
      xi.type = 'number'
      xi.step = '0.2'
      xi.className = 'lm-jxg-input'
      xi.value = String(obj.x)
      xi.addEventListener('change', () => pushScene(() => { obj.x = Number(xi.value) || 0 }))
      const yi = document.createElement('input')
      yi.type = 'number'
      yi.step = '0.2'
      yi.className = 'lm-jxg-input'
      yi.value = String(obj.y)
      yi.addEventListener('change', () => pushScene(() => { obj.y = Number(yi.value) || 0 }))
      xg.append(makeField('x 坐标', xi), makeField('y 坐标', yi))
      propCard.appendChild(xg)
    }

    if (obj.type === 'point') {
      const lab = document.createElement('label')
      lab.className = 'lm-jxg-check'
      const fixChk = document.createElement('input')
      fixChk.type = 'checkbox'
      fixChk.checked = Boolean(obj.fixed)
      fixChk.addEventListener('change', () => pushScene(() => { obj.fixed = fixChk.checked }))
      lab.append(fixChk, document.createTextNode('固定不可拖动'))
      propCard.appendChild(lab)
    }

    if (obj.type === 'text') {
      const texIn = document.createElement('input')
      texIn.className = 'lm-jxg-input'
      texIn.value = obj.tex
      texIn.addEventListener('change', () => pushScene(() => { obj.tex = texIn.value }))
      propCard.appendChild(makeField('LaTeX 内容', texIn))
    }

    if (obj.type === 'functiongraph') {
      const exIn = document.createElement('input')
      exIn.className = 'lm-jxg-input'
      exIn.value = obj.expr
      exIn.placeholder = '如 a*sin(x) + 1'
      exIn.addEventListener('change', () => {
        const res = compileMathExpr(exIn.value)
        if (!res.fn) {
          setStatus(`表达式错误：${res.error}`, true)
          return
        }
        pushScene(() => { obj.expr = exIn.value.trim() })
        setStatus(`已更新函数 y = ${obj.expr}`, false)
      })
      propCard.appendChild(makeField('安全表达式（支持滑块参数）', exIn))
    }

    if (obj.type === 'slider') {
      const sg = document.createElement('div')
      sg.className = 'lm-jxg-grid-2'
      const minIn = document.createElement('input')
      minIn.type = 'number'
      minIn.className = 'lm-jxg-input'
      minIn.value = String(obj.min)
      minIn.addEventListener('change', () => pushScene(() => { obj.min = Number(minIn.value) || 0 }))
      const maxIn = document.createElement('input')
      maxIn.type = 'number'
      maxIn.className = 'lm-jxg-input'
      maxIn.value = String(obj.max)
      maxIn.addEventListener('change', () => pushScene(() => { obj.max = Number(maxIn.value) || 1 }))
      const initIn = document.createElement('input')
      initIn.type = 'number'
      initIn.className = 'lm-jxg-input'
      initIn.value = String(obj.initial)
      initIn.addEventListener('change', () => pushScene(() => { obj.initial = Number(initIn.value) || 0 }))
      const snapIn = document.createElement('input')
      snapIn.type = 'number'
      snapIn.step = '0.05'
      snapIn.className = 'lm-jxg-input'
      snapIn.value = String(obj.snap ?? 0.1)
      snapIn.addEventListener('change', () => pushScene(() => { obj.snap = Math.max(0.01, Number(snapIn.value) || 0.1) }))
      sg.append(makeField('最小值', minIn), makeField('最大值', maxIn), makeField('初始值', initIn), makeField('步进', snapIn))
      propCard.appendChild(sg)
    }

    if ('dash' in obj) {
      const dashSel = document.createElement('select')
      dashSel.className = 'lm-jxg-select'
      dashSel.innerHTML = '<option value="0">实线</option><option value="1">点划线</option><option value="2">虚线</option>'
      dashSel.value = String(obj.dash ?? 0)
      dashSel.addEventListener('change', () => pushScene(() => { obj.dash = Number(dashSel.value) }))
      propCard.appendChild(makeField('线型', dashSel))
    }

    side.appendChild(propCard)
  }

  remountBoard()
  syncUi()
  syncSide()

  return {
    getScene: () => cloneScene(scene),
    destroy: () => {
      mounted?.destroy()
      shell.remove()
    },
  }
}

export function openJxgEditorModal(
  initialScene: JxgScene | undefined,
  onApply: (scene: JxgScene) => void,
): () => void {
  const mask = document.createElement('div')
  mask.className = 'lm-jxg-modal-mask'
  mask.dataset.lmRuntime = '1'
  const modal = document.createElement('div')
  modal.className = 'lm-jxg-modal'
  mask.appendChild(modal)
  document.body.appendChild(mask)

  let handle: JxgEditorHandle | null = null
  const close = (): void => {
    document.removeEventListener('keydown', onKey, true)
    handle?.destroy()
    mask.remove()
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }
  document.addEventListener('keydown', onKey, true)
  handle = mountJxgEditor(modal, {
    initialScene,
    embedded: true,
    onApply: (scene) => {
      onApply(scene)
      close()
    },
    onCancel: close,
  })
  return close
}

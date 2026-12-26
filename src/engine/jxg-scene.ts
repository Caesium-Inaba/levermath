import JXG from 'jsxgraph'
import katex from 'katex'
import { compileMathExpr } from '../editor/jxg/expr'
import { parseJxgScene, type JxgObjectSpec, type JxgScene } from '../editor/jxg/schema'

const sceneCleanups = new WeakMap<HTMLElement, () => void>()

export interface MountJxgSceneOptions {
  readonly?: boolean
  onPointDrag?: (id: string, x: number, y: number) => void
  onSelectObject?: (id: string) => void
}

export interface MountedJxgScene {
  board: any
  objects: Map<string, any>
  destroy: () => void
}

function applyKatexLabel(obj: any, tex: string, color: string, fontSize = 17): void {
  const node: HTMLElement | undefined = obj?.label?.rendNode ?? obj?.rendNode
  if (!node || !tex) return
  try {
    katex.render(tex, node, { throwOnError: false, displayMode: false, output: 'html' })
    node.style.color = color
    node.style.fontSize = `${fontSize}px`
    node.style.fontFamily = 'inherit'
  } catch {
    // 忽略标签渲染异常，不影响几何对象本身
  }
}

export function mountJxgScene(
  el: HTMLElement,
  scene: JxgScene,
  opts: MountJxgSceneOptions = {},
): MountedJxgScene {
  ;(JXG.Options.text as unknown as { fontFamily: string }).fontFamily = 'Latin Modern Roman'

  const board = JXG.JSXGraph.initBoard(el, {
    renderer: 'svg',
    boundingbox: scene.boundingbox,
    axis: scene.axis,
    grid: scene.grid,
    keepaspectratio: scene.keepaspectratio,
    showNavigation: false,
    showCopyright: false,
    pan: { enabled: false },
    zoom: { enabled: false },
    backgroundColor: 'none',
  } as never)

  const objects = new Map<string, any>()
  const sliders = new Map<string, any>()
  const pending = scene.objects.slice()

  const varsSnapshot = (x?: number): Record<string, number> => {
    const vars: Record<string, number> = {}
    if (x !== undefined) vars.x = x
    sliders.forEach((s, name) => {
      vars[name] = Number(s.Value())
    })
    return vars
  }

  const tryCreate = (spec: JxgObjectSpec): boolean => {
    const col = spec.color ?? '#20206e'
    const visible = spec.visible !== false
    let obj: any = null

    if (spec.type === 'point') {
      obj = board.create('point', [spec.x, spec.y], {
        name: spec.name ?? spec.id,
        fixed: opts.readonly ? true : Boolean(spec.fixed),
        size: spec.size ?? 3.5,
        strokeColor: col,
        fillColor: col,
        visible,
        withLabel: spec.showLabel !== false,
        highlight: true,
        label: { offset: [6, 10], strokeColor: col },
      })
      if (spec.showLabel !== false) applyKatexLabel(obj, spec.name ?? spec.id, col, 17)
      if (opts.onPointDrag) {
        obj.on('drag', () => opts.onPointDrag?.(spec.id, obj.X(), obj.Y()))
      }
    } else if (spec.type === 'slider') {
      const w = spec.width ?? 3.6
      obj = board.create(
        'slider',
        [[spec.x, spec.y], [spec.x + w, spec.y], [spec.min, spec.initial, spec.max]],
        {
          name: spec.name,
          snapWidth: spec.snap ?? 0.1,
          visible,
          baseline: { strokeColor: '#6b6b78', strokeWidth: 2 },
          highline: { strokeColor: col, strokeWidth: 3 },
          fillColor: col,
          strokeColor: col,
          label: { strokeColor: col, fontSize: 15 },
        },
      )
      sliders.set(spec.name, obj)
    } else if (spec.type === 'midpoint') {
      const a = objects.get(spec.a)
      const b = objects.get(spec.b)
      if (!a || !b) return false
      obj = board.create('midpoint', [a, b], {
        name: spec.name ?? spec.id,
        size: 3,
        strokeColor: col,
        fillColor: col,
        visible,
        withLabel: spec.showLabel !== false,
        label: { offset: [6, 10], strokeColor: col },
      })
      if (spec.showLabel !== false) applyKatexLabel(obj, spec.name ?? spec.id, col, 17)
    } else if (spec.type === 'segment') {
      const a = objects.get(spec.a)
      const b = objects.get(spec.b)
      if (!a || !b) return false
      obj = board.create('segment', [a, b], {
        strokeColor: col,
        strokeWidth: spec.strokeWidth ?? 2.2,
        dash: spec.dash ?? 0,
        visible,
        withLabel: Boolean(spec.showLabel && spec.name),
      })
    } else if (spec.type === 'line') {
      const a = objects.get(spec.a)
      const b = objects.get(spec.b)
      if (!a || !b) return false
      obj = board.create('line', [a, b], {
        strokeColor: col,
        strokeWidth: spec.strokeWidth ?? 1.8,
        dash: spec.dash ?? 0,
        visible,
      })
    } else if (spec.type === 'circle') {
      const c = objects.get(spec.center)
      if (!c) return false
      const second = spec.through ? objects.get(spec.through) : (spec.radius ?? 2)
      if (spec.through && !second) return false
      obj = board.create('circle', [c, second], {
        strokeColor: col,
        strokeWidth: spec.strokeWidth ?? 2,
        dash: spec.dash ?? 0,
        visible,
      })
    } else if (spec.type === 'perp') {
      const line = objects.get(spec.line)
      const pt = objects.get(spec.point)
      if (!line || !pt) return false
      obj = board.create('perpendicular', [line, pt], {
        strokeColor: col,
        strokeWidth: spec.strokeWidth ?? 1.6,
        dash: spec.dash ?? 1,
        visible,
      })
    } else if (spec.type === 'parallel') {
      const line = objects.get(spec.line)
      const pt = objects.get(spec.point)
      if (!line || !pt) return false
      obj = board.create('parallel', [line, pt], {
        strokeColor: col,
        strokeWidth: spec.strokeWidth ?? 1.6,
        dash: spec.dash ?? 1,
        visible,
      })
    } else if (spec.type === 'perpbisector') {
      const a = objects.get(spec.a)
      const b = objects.get(spec.b)
      if (!a || !b) return false
      // JSXGraph 无 perpendicularbisector 元素名，用隐藏中点 + 隐藏连线 + 垂线合成，随动完全一致
      const mid = board.create('midpoint', [a, b], { visible: false, withLabel: false, fixed: true })
      const base = board.create('line', [a, b], { visible: false, withLabel: false, fixed: true })
      obj = board.create('perpendicular', [base, mid], {
        strokeColor: col,
        strokeWidth: spec.strokeWidth ?? 1.8,
        dash: spec.dash ?? 1,
        visible,
      })
    } else if (spec.type === 'intersection') {
      const o1 = objects.get(spec.o1)
      const o2 = objects.get(spec.o2)
      if (!o1 || !o2) return false
      obj = board.create('intersection', [o1, o2, spec.index ?? 0], {
        name: spec.name ?? spec.id,
        size: 3.2,
        strokeColor: col,
        fillColor: col,
        visible,
        withLabel: spec.showLabel !== false,
        label: { offset: [6, 10], strokeColor: col },
      })
      if (spec.showLabel !== false) applyKatexLabel(obj, spec.name ?? spec.id, col, 17)
    } else if (spec.type === 'polygon') {
      const pts = spec.points.map((pid) => objects.get(pid))
      if (pts.some((p) => !p)) return false
      obj = board.create('polygon', pts, {
        fillColor: col,
        fillOpacity: spec.fillOpacity ?? 0.14,
        visible,
        borders: { strokeColor: col, strokeWidth: 1.8 },
      })
    } else if (spec.type === 'angle') {
      const a = objects.get(spec.a)
      const v = objects.get(spec.vertex)
      const b = objects.get(spec.b)
      if (!a || !v || !b) return false
      obj = board.create('angle', [a, v, b], {
        radius: spec.radius ?? 0.8,
        color: col,
        name: spec.label ?? '',
        visible,
      })
    } else if (spec.type === 'text') {
      obj = board.create('text', [spec.x, spec.y, spec.tex], {
        fontSize: spec.fontSize ?? 18,
        strokeColor: col,
        visible,
        fixed: false,
      })
      applyKatexLabel(obj, spec.tex, col, spec.fontSize ?? 18)
      if (opts.onPointDrag) {
        obj.on('drag', () => opts.onPointDrag?.(spec.id, obj.X(), obj.Y()))
      }
    } else if (spec.type === 'functiongraph') {
      // 函数图像放在最后一轮或直接求值（可引用已挂载的 slider）
      const compiled = compileMathExpr(spec.expr)
      if (!compiled.fn) {
        console.warn(`[jxg-scene] 函数表达式无效（${spec.expr}）：${compiled.error}`)
        return true
      }
      const fn = compiled.fn
      obj = board.create('functiongraph', [(x: number) => fn(varsSnapshot(x))], {
        strokeColor: col,
        strokeWidth: spec.strokeWidth ?? 2.4,
        visible,
      })
    }

    if (obj) {
      objects.set(spec.id, obj)
      if (opts.onSelectObject) {
        obj.on('down', () => opts.onSelectObject?.(spec.id))
      }
      return true
    }
    return false
  }

  // 多轮拓扑挂载：先非函数对象，再函数图像（确保 slider 已就绪）
  const nonFuncs = pending.filter((o) => o.type !== 'functiongraph')
  const funcs = pending.filter((o) => o.type === 'functiongraph')

  const tryCreateSafe = (spec: JxgObjectSpec): boolean => {
    try {
      return tryCreate(spec)
    } catch (error) {
      console.warn(`[jxg-scene] 创建对象 ${spec.id} (${spec.type}) 失败：`, error)
      return true
    }
  }

  let queue: JxgObjectSpec[] = nonFuncs
  for (let pass = 0; pass <= nonFuncs.length && queue.length > 0; pass++) {
    const next: JxgObjectSpec[] = []
    let progressed = false
    for (const spec of queue) {
      if (tryCreateSafe(spec)) progressed = true
      else next.push(spec)
    }
    queue = next
    if (!progressed) break
  }
  funcs.forEach((spec) => tryCreateSafe(spec))

  const destroy = (): void => {
    try {
      JXG.JSXGraph.freeBoard(board)
    } catch {
      // 忽略已释放的 board
    }
  }

  return { board, objects, destroy }
}

export function unmountJxgScenes(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-jxg-scene]').forEach((el) => {
    const cleanup = sceneCleanups.get(el)
    if (cleanup) {
      cleanup()
      sceneCleanups.delete(el)
    }
    el.querySelectorAll(':scope > .lm-jxg-board').forEach((n) => n.remove())
    delete el.dataset.jxgMounted
  })
}

export function mountJxgScenes(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-jxg-scene]').forEach((el) => {
    if (el.dataset.jxgMounted === '1') return
    const cfgScript = el.querySelector<HTMLScriptElement>(':scope > script.lm-jxg-cfg')
    if (!cfgScript?.textContent) return
    // 只有容器可见且有实际宽高时才挂载，避免隐藏帧里 JSXGraph 测量到 0×0
    const rect = el.getBoundingClientRect()
    if (rect.width < 10 || rect.height < 10) return

    try {
      const scene = parseJxgScene(JSON.parse(cfgScript.textContent))
      if (!scene) return
      el.querySelectorAll(':scope > .lm-jxg-board').forEach((n) => n.remove())
      const boardDiv = document.createElement('div')
      boardDiv.className = 'lm-jxg-board'
      boardDiv.style.width = '100%'
      boardDiv.style.height = '100%'
      el.appendChild(boardDiv)
      const mounted = mountJxgScene(boardDiv, scene)
      sceneCleanups.set(el, mounted.destroy)
      el.dataset.jxgMounted = '1'
    } catch (error) {
      console.warn('[jxg-scene] 场景 JSON 解析失败：', error)
    }
  })
}

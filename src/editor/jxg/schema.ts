export type JxgObjectType =
  | 'point'
  | 'midpoint'
  | 'segment'
  | 'line'
  | 'circle'
  | 'perp'
  | 'parallel'
  | 'perpbisector'
  | 'intersection'
  | 'slider'
  | 'functiongraph'
  | 'polygon'
  | 'angle'
  | 'text'

export interface JxgBaseSpec {
  id: string
  type: JxgObjectType
  name?: string
  color?: string
  showLabel?: boolean
  visible?: boolean
}

export interface JxgPointSpec extends JxgBaseSpec {
  type: 'point'
  x: number
  y: number
  fixed?: boolean
  size?: number
}

export interface JxgMidpointSpec extends JxgBaseSpec {
  type: 'midpoint'
  a: string
  b: string
}

export interface JxgSegmentSpec extends JxgBaseSpec {
  type: 'segment'
  a: string
  b: string
  dash?: number
  strokeWidth?: number
}

export interface JxgLineSpec extends JxgBaseSpec {
  type: 'line'
  a: string
  b: string
  dash?: number
  strokeWidth?: number
}

export interface JxgCircleSpec extends JxgBaseSpec {
  type: 'circle'
  center: string
  through?: string
  radius?: number
  dash?: number
  strokeWidth?: number
}

export interface JxgPerpSpec extends JxgBaseSpec {
  type: 'perp'
  line: string
  point: string
  dash?: number
  strokeWidth?: number
}

export interface JxgParallelSpec extends JxgBaseSpec {
  type: 'parallel'
  line: string
  point: string
  dash?: number
  strokeWidth?: number
}

export interface JxgPerpBisectorSpec extends JxgBaseSpec {
  type: 'perpbisector'
  a: string
  b: string
  dash?: number
  strokeWidth?: number
}

export interface JxgIntersectionSpec extends JxgBaseSpec {
  type: 'intersection'
  o1: string
  o2: string
  index?: 0 | 1
}

export interface JxgSliderSpec extends JxgBaseSpec {
  type: 'slider'
  name: string
  min: number
  max: number
  initial: number
  snap?: number
  x: number
  y: number
  width?: number
}

export interface JxgFunctionSpec extends JxgBaseSpec {
  type: 'functiongraph'
  expr: string
  strokeWidth?: number
}

export interface JxgPolygonSpec extends JxgBaseSpec {
  type: 'polygon'
  points: string[]
  fillOpacity?: number
}

export interface JxgAngleSpec extends JxgBaseSpec {
  type: 'angle'
  a: string
  vertex: string
  b: string
  label?: string
  radius?: number
}

export interface JxgTextSpec extends JxgBaseSpec {
  type: 'text'
  x: number
  y: number
  tex: string
  fontSize?: number
}

export type JxgObjectSpec =
  | JxgPointSpec
  | JxgMidpointSpec
  | JxgSegmentSpec
  | JxgLineSpec
  | JxgCircleSpec
  | JxgPerpSpec
  | JxgParallelSpec
  | JxgPerpBisectorSpec
  | JxgIntersectionSpec
  | JxgSliderSpec
  | JxgFunctionSpec
  | JxgPolygonSpec
  | JxgAngleSpec
  | JxgTextSpec

export interface JxgScene {
  version: 1
  boundingbox: [number, number, number, number]
  axis: boolean
  grid: boolean
  keepaspectratio: boolean
  objects: JxgObjectSpec[]
}

export function defaultJxgScene(): JxgScene {
  return {
    version: 1,
    boundingbox: [-6, 5, 6, -5],
    axis: true,
    grid: true,
    keepaspectratio: true,
    objects: [
      { id: 'A', type: 'point', name: 'A', x: -2, y: 1, color: '#b5342a', showLabel: true },
      { id: 'B', type: 'point', name: 'B', x: 3, y: 2, color: '#b5342a', showLabel: true },
      { id: 's1', type: 'segment', a: 'A', b: 'B', color: '#2b5fa8', strokeWidth: 2.5 },
      { id: 'M', type: 'midpoint', name: 'M', a: 'A', b: 'B', color: '#2e8540', showLabel: true },
    ],
  }
}

export function parseJxgScene(raw: unknown): JxgScene | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (r.version !== 1 || !Array.isArray(r.objects) || !Array.isArray(r.boundingbox) || r.boundingbox.length !== 4) {
    return null
  }
  const bb = r.boundingbox.map(Number) as [number, number, number, number]
  if (bb.some((n) => !Number.isFinite(n))) return null
  return {
    version: 1,
    boundingbox: bb,
    axis: r.axis !== false,
    grid: Boolean(r.grid),
    keepaspectratio: r.keepaspectratio !== false,
    objects: JSON.parse(JSON.stringify(r.objects)) as JxgObjectSpec[],
  }
}

export function serializeJxgScene(scene: JxgScene): string {
  return JSON.stringify(scene).replace(/</g, '\\u003c')
}

export function exportJxgHtmlSnippet(
  scene: JxgScene,
  rect: { left: number; top: number; width: number; height: number } = { left: 260, top: 120, width: 760, height: 500 },
): string {
  return `<div class="lm-jxg-scene" data-jxg-scene="1" style="left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px"><script type="application/json" class="lm-jxg-cfg">${serializeJxgScene(scene)}</script></div>`
}

export function exportJxgJsSnippet(scene: JxgScene): string {
  const lines: string[] = [
    "import JXG from 'jsxgraph'",
    '',
    'export function mountCustomBoard(el: HTMLElement) {',
    '  const board = JXG.JSXGraph.initBoard(el, {',
    "    renderer: 'svg',",
    `    boundingbox: [${scene.boundingbox.join(', ')}],`,
    `    axis: ${scene.axis},`,
    `    grid: ${scene.grid},`,
    `    keepaspectratio: ${scene.keepaspectratio},`,
    '    showNavigation: false,',
    '    showCopyright: false,',
    '  })',
    '  const objs: Record<string, any> = {}',
  ]
  for (const o of scene.objects) {
    const k = JSON.stringify(o.id)
    const col = JSON.stringify(o.color ?? '#20206e')
    if (o.type === 'point') {
      lines.push(`  objs[${k}] = board.create('point', [${o.x}, ${o.y}], { name: ${JSON.stringify(o.name ?? o.id)}, fixed: ${Boolean(o.fixed)}, strokeColor: ${col}, fillColor: ${col} })`)
    } else if (o.type === 'midpoint') {
      lines.push(`  objs[${k}] = board.create('midpoint', [objs[${JSON.stringify(o.a)}], objs[${JSON.stringify(o.b)}]], { name: ${JSON.stringify(o.name ?? o.id)}, strokeColor: ${col}, fillColor: ${col} })`)
    } else if (o.type === 'segment') {
      lines.push(`  objs[${k}] = board.create('segment', [objs[${JSON.stringify(o.a)}], objs[${JSON.stringify(o.b)}]], { strokeColor: ${col}, dash: ${o.dash ?? 0}, strokeWidth: ${o.strokeWidth ?? 2} })`)
    } else if (o.type === 'line') {
      lines.push(`  objs[${k}] = board.create('line', [objs[${JSON.stringify(o.a)}], objs[${JSON.stringify(o.b)}]], { strokeColor: ${col}, dash: ${o.dash ?? 0}, strokeWidth: ${o.strokeWidth ?? 2} })`)
    } else if (o.type === 'circle') {
      const target = o.through ? `objs[${JSON.stringify(o.through)}]` : String(o.radius ?? 2)
      lines.push(`  objs[${k}] = board.create('circle', [objs[${JSON.stringify(o.center)}], ${target}], { strokeColor: ${col}, dash: ${o.dash ?? 0}, strokeWidth: ${o.strokeWidth ?? 2} })`)
    } else if (o.type === 'perp') {
      lines.push(`  objs[${k}] = board.create('perpendicular', [objs[${JSON.stringify(o.line)}], objs[${JSON.stringify(o.point)}]], { strokeColor: ${col}, dash: ${o.dash ?? 1} })`)
    } else if (o.type === 'parallel') {
      lines.push(`  objs[${k}] = board.create('parallel', [objs[${JSON.stringify(o.line)}], objs[${JSON.stringify(o.point)}]], { strokeColor: ${col}, dash: ${o.dash ?? 1} })`)
    } else if (o.type === 'perpbisector') {
      lines.push(
        `  {`,
        `    const _m = board.create('midpoint', [objs[${JSON.stringify(o.a)}], objs[${JSON.stringify(o.b)}]], { visible: false, withLabel: false })`,
        `    const _l = board.create('line', [objs[${JSON.stringify(o.a)}], objs[${JSON.stringify(o.b)}]], { visible: false, withLabel: false })`,
        `    objs[${k}] = board.create('perpendicular', [_l, _m], { strokeColor: ${col}, dash: ${o.dash ?? 1} })`,
        `  }`,
      )
    } else if (o.type === 'intersection') {
      lines.push(`  objs[${k}] = board.create('intersection', [objs[${JSON.stringify(o.o1)}], objs[${JSON.stringify(o.o2)}], ${o.index ?? 0}], { name: ${JSON.stringify(o.name ?? o.id)}, strokeColor: ${col}, fillColor: ${col} })`)
    } else if (o.type === 'slider') {
      lines.push(`  objs[${k}] = board.create('slider', [[${o.x}, ${o.y}], [${o.x + (o.width ?? 4)}, ${o.y}], [${o.min}, ${o.initial}, ${o.max}]], { name: ${JSON.stringify(o.name)}, snapWidth: ${o.snap ?? 0.1} })`)
    } else if (o.type === 'functiongraph') {
      lines.push(`  // 函数表达式：${o.expr}`)
      lines.push(`  objs[${k}] = board.create('functiongraph', [(x: number) => 0], { strokeColor: ${col}, strokeWidth: ${o.strokeWidth ?? 2} })`)
    } else if (o.type === 'polygon') {
      const pts = o.points.map((p) => `objs[${JSON.stringify(p)}]`).join(', ')
      lines.push(`  objs[${k}] = board.create('polygon', [${pts}], { fillColor: ${col}, fillOpacity: ${o.fillOpacity ?? 0.15} })`)
    } else if (o.type === 'angle') {
      lines.push(`  objs[${k}] = board.create('angle', [objs[${JSON.stringify(o.a)}], objs[${JSON.stringify(o.vertex)}], objs[${JSON.stringify(o.b)}]], { name: ${JSON.stringify(o.label ?? '')}, color: ${col} })`)
    } else if (o.type === 'text') {
      lines.push(`  objs[${k}] = board.create('text', [${o.x}, ${o.y}, ${JSON.stringify(o.tex)}], { fontSize: ${o.fontSize ?? 18}, strokeColor: ${col} })`)
    }
  }
  lines.push('  return () => JXG.JSXGraph.freeBoard(board)', '}')
  return lines.join('\n')
}

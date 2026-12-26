import { normalizeTransition, transitionFrames } from './morph'
import { hideAllSteps, hideLaterSteps, playEnter, revealAll, stepsOf } from './enter'
import { emphasisSteps, motionSteps, playEmphasis, playMotion, setMotionState } from './motion'
import type { FrameSpec, StepState, TransitionName } from './types'

export interface StageOptions {
  width?: number
  height?: number
  defaultTransition?: TransitionName
  onChange?: (index: number, count: number) => void
  onStepChange?: (state: StepState) => void
}

// 只负责帧的渲染、切换与分步状态，不管侧栏、缩放和全屏。
export class Stage {
  readonly width: number
  readonly height: number
  private frames: HTMLElement[] = []
  private cur = 0
  private busy = false
  private editing = false
  private step = 1
  private steps: number[] = [1]
  private defaultTransition: TransitionName
  private onChange?: (index: number, count: number) => void
  private onStepChange?: (state: StepState) => void

  constructor(
    private container: HTMLElement,
    opts: StageOptions = {},
  ) {
    this.width = opts.width ?? 1280
    this.height = opts.height ?? 720
    this.defaultTransition = opts.defaultTransition ?? 'morph'
    this.onChange = opts.onChange
    this.onStepChange = opts.onStepChange
    container.style.width = `${this.width}px`
    container.style.height = `${this.height}px`
  }

  private buildFrameEl(spec: FrameSpec, visible: boolean): HTMLElement {
    const frame = document.createElement('section')
    frame.className = 'frame'
    frame.dataset.frame = spec.id
    frame.dataset.name = spec.name
    if (spec.transition) frame.dataset.transition = spec.transition
    frame.innerHTML = spec.html
    frame.style.display = visible ? 'block' : 'none'
    return frame
  }

  mount(specs: FrameSpec[]): void {
    this.container.innerHTML = ''
    this.frames = []
    this.cur = 0
    specs.forEach((spec, i) => {
      const frame = this.buildFrameEl(spec, i === 0)
      this.container.appendChild(frame)
      this.frames.push(frame)
    })
    this.prepare()
    this.emit()
    this.emitStep()
  }

  // 初次挂载没有经过 go()，也要算好首帧的步骤与隐藏状态。
  prepare(): void {
    const frame = this.frames[this.cur]
    if (!frame) return
    this.steps = this.collectSteps(frame)
    if (this.editing) {
      this.step = this.steps[this.steps.length - 1]
      revealAll(frame)
      setMotionState(frame, false)
    } else {
      this.step = this.steps[0]
      hideLaterSteps(frame)
      setMotionState(frame, false)
    }
    this.emitStep()
  }

  private collectSteps(frame: HTMLElement): number[] {
    return [...new Set([...stepsOf(frame), ...motionSteps(frame), ...emphasisSteps(frame)])].sort(
      (a, b) => a - b,
    )
  }

  go(n: number, reveal = false): void {
    if (this.busy || n < 0 || n >= this.frames.length || n === this.cur) return

    const from = this.frames[this.cur]
    const to = this.frames[n]
    const direction = n > this.cur ? 1 : -1
    // 先让目标帧可见，交互组件（如 JSXGraph）才能量到容器尺寸
    to.style.display = 'block'
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    this.cur = n
    this.steps = this.collectSteps(to)

    if (this.editing) {
      from.style.display = 'none'
      to.style.display = 'block'
      revealAll(to)
      setMotionState(to, false)
      this.step = this.steps[this.steps.length - 1]
      this.emit()
      this.emitStep()
      to.dispatchEvent(new CustomEvent('frameenter', { bubbles: true }))
      return
    }

    this.busy = true
    if (reveal) {
      revealAll(to)
      setMotionState(to, true)
      this.step = this.steps[this.steps.length - 1]
    } else {
      this.step = this.steps[0]
      if (reduce) {
        hideLaterSteps(to)
      } else {
        // 切换期间先暂藏第 1 步入场元素，等旧帧退场完毕后再放出来，彻底杜绝公式抢跑叠影
        hideAllSteps(to)
      }
      setMotionState(to, false)
    }
    this.emit()
    this.emitStep()
    // 交互组件可以监听自己所在帧的 frameenter，做自动演示之类的开场
    to.dispatchEvent(new CustomEvent('frameenter', { bubbles: true }))

    if (reduce) {
      from.style.display = 'none'
      to.style.display = 'block'
      if (!reveal) playEnter(to, 1)
      this.busy = false
      return
    }

    const kind = normalizeTransition(to.dataset.transition ?? this.defaultTransition)
    transitionFrames(from, to, this.scaleFactor(), kind, direction).then(() => {
      if (!reveal && !this.editing) playEnter(to, 1)
      this.busy = false
    })
  }

  // 翻页时先看本帧还有没有没放出来的步骤，有就先放一步，没有才翻页
  next(): void {
    if (this.busy) return
    const frame = this.frames[this.cur]
    const i = this.steps.indexOf(this.step)
    if (i >= 0 && i < this.steps.length - 1) {
      this.step = this.steps[i + 1]
      this.emitStep()
      playEnter(frame, this.step)
      this.busy = true
      void Promise.all([
        playMotion(frame, this.step),
        playEmphasis(frame, this.step),
      ])
        .catch((error: unknown) => {
          console.error('帧内动画失败', error)
        })
        .finally(() => {
          this.busy = false
        })
      return
    }
    this.go(this.cur + 1)
  }

  // 往回翻时把上一帧的步骤全部放出来，免得内容缺一半
  prev(): void {
    if (this.busy) return
    this.go(this.cur - 1, true)
  }

  setEditing(on: boolean): void {
    this.editing = on
    const frame = this.frames[this.cur]
    if (!frame) return
    this.steps = this.collectSteps(frame)
    if (on) {
      revealAll(frame)
      setMotionState(frame, false)
      this.step = this.steps[this.steps.length - 1]
    } else {
      this.step = this.steps[0]
      hideLaterSteps(frame)
      setMotionState(frame, false)
      playEnter(frame, 1)
    }
    this.emitStep()
  }

  setDefaultTransition(kind: TransitionName): void {
    this.defaultTransition = normalizeTransition(kind)
  }

  replaceFrameContent(index: number, spec: FrameSpec): HTMLElement | null {
    const frame = this.frames[index]
    if (!frame) return null
    frame.dataset.frame = spec.id
    frame.dataset.name = spec.name
    if (spec.transition) frame.dataset.transition = spec.transition
    else frame.removeAttribute('data-transition')
    frame.innerHTML = spec.html
    if (index === this.cur) {
      this.prepare()
    }
    return frame
  }

  replaceAllFrames(specs: FrameSpec[], targetIndex = 0): void {
    const safeIdx = Math.max(0, Math.min(specs.length - 1, targetIndex))
    this.container.innerHTML = ''
    this.frames = []
    this.cur = safeIdx
    specs.forEach((spec, i) => {
      const frame = this.buildFrameEl(spec, i === safeIdx)
      this.container.appendChild(frame)
      this.frames.push(frame)
    })
    this.prepare()
    this.emit()
    this.emitStep()
  }

  // 编辑态单次试播某个跨帧切换效果
  previewTransition(kind: TransitionName): void {
    const to = this.frames[this.cur]
    if (!to || this.busy) return
    const fallbackIdx = this.cur > 0 ? this.cur - 1 : this.cur + 1
    const source = this.frames[fallbackIdx] ?? to
    const ghost = source.cloneNode(true) as HTMLElement
    ghost.style.display = 'block'
    ghost.style.pointerEvents = 'none'
    this.container.insertBefore(ghost, to)
    this.busy = true
    transitionFrames(ghost, to, this.scaleFactor(), normalizeTransition(kind), 1).finally(() => {
      ghost.remove()
      to.style.display = 'block'
      this.busy = false
    })
  }

  stepState(): StepState {
    const idx = Math.max(0, this.steps.indexOf(this.step))
    return {
      stepIndex: idx + 1,
      stepCount: this.steps.length,
      stepValue: this.step,
    }
  }

  get index(): number {
    return this.cur
  }

  get count(): number {
    return this.frames.length
  }

  get frameEls(): HTMLElement[] {
    return this.frames.slice()
  }

  private emit(): void {
    this.onChange?.(this.cur, this.frames.length)
  }

  private emitStep(): void {
    this.onStepChange?.(this.stepState())
  }

  private scaleFactor(): number {
    const w = this.container.getBoundingClientRect().width || this.width
    return w / this.width
  }
}

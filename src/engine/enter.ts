import type { EnterName } from './types'

const EASE = 'cubic-bezier(.22,.61,.36,1)'
const POP_EASE = 'cubic-bezier(.34,1.56,.64,1)'
const DIST = 18

function offset(dir: EnterName): [number, number] {
  switch (dir) {
    case 'down':
      return [0, -DIST]
    case 'left':
      return [DIST, 0]
    case 'right':
      return [-DIST, 0]
    case 'fade':
      return [0, 0]
    default:
      return [0, DIST]
  }
}

function specFor(dir: EnterName): { keyframes: Keyframe[]; duration: number; easing: string } {
  switch (dir) {
    case 'clip-left':
      return {
        keyframes: [
          { clipPath: 'inset(0 100% 0 0)', opacity: 0.92 },
          { clipPath: 'inset(0 0% 0 0)', opacity: 1 },
        ],
        duration: 520,
        easing: EASE,
      }
    case 'clip-up':
      return {
        keyframes: [
          { clipPath: 'inset(100% 0 0 0)', opacity: 0.92 },
          { clipPath: 'inset(0% 0 0 0)', opacity: 1 },
        ],
        duration: 480,
        easing: EASE,
      }
    case 'scale-in':
      return {
        keyframes: [
          { opacity: 0, transform: 'scale(0.92)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        duration: 400,
        easing: EASE,
      }
    case 'blur-in':
      return {
        keyframes: [
          { opacity: 0, filter: 'blur(6px)', transform: 'translateY(6px)' },
          { opacity: 1, filter: 'blur(0px)', transform: 'none' },
        ],
        duration: 380,
        easing: EASE,
      }
    case 'pop':
      return {
        keyframes: [
          { opacity: 0, transform: 'scale(0.84)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        duration: 420,
        easing: POP_EASE,
      }
    default: {
      const [dx, dy] = offset(dir)
      return {
        keyframes: [
          { opacity: 0, transform: `translate(${dx}px, ${dy}px)` },
          { opacity: 1, transform: 'none' },
        ],
        duration: 420,
        easing: EASE,
      }
    }
  }
}

function clearInlineEnter(el: HTMLElement): void {
  el.style.opacity = ''
  el.style.transform = ''
  el.style.clipPath = ''
  el.style.filter = ''
}

// 帧内元素的分步序号，没写就算第一步
export function stepOf(el: HTMLElement): number {
  return Number(el.dataset.step ?? 1) || 1
}

export function stepsOf(frame: HTMLElement): number[] {
  const set = new Set<number>([1])
  frame.querySelectorAll<HTMLElement>('[data-enter]').forEach((el) => set.add(stepOf(el)))
  return [...set].sort((a, b) => a - b)
}

// 进入一帧时先把后面的步骤按住，等 PgDn 再放出来
export function hideLaterSteps(frame: HTMLElement): void {
  frame.querySelectorAll<HTMLElement>('[data-enter]').forEach((el) => {
    if (stepOf(el) > 1) el.style.opacity = '0'
  })
}

// 切换动画期间暂藏全部入场元素，防止第 1 步在新旧帧交替时抢跑产生叠影
export function hideAllSteps(frame: HTMLElement): void {
  frame.querySelectorAll<HTMLElement>('[data-enter]').forEach((el) => {
    el.getAnimations().forEach((anim) => anim.cancel())
    el.style.opacity = '0'
  })
}

export function revealAll(frame: HTMLElement): void {
  frame.querySelectorAll<HTMLElement>('[data-enter]').forEach((el) => {
    el.getAnimations().forEach((anim) => anim.cancel())
    clearInlineEnter(el)
  })
}

function runEnter(el: HTMLElement, delay: number, durationOverride?: number): void {
  const dir = (el.dataset.enter || 'up') as EnterName
  const { keyframes, duration, easing } = specFor(dir)
  el.getAnimations().forEach((anim) => anim.cancel())
  clearInlineEnter(el)

  const anim = el.animate(keyframes, {
    duration: durationOverride ?? duration,
    delay,
    easing,
    fill: 'both',
  })

  anim.finished
    .then(() => {
      anim.cancel()
      clearInlineEnter(el)
    })
    .catch(() => {
      clearInlineEnter(el)
    })
}

// 只播一批：帧里写 data-enter，data-step="2" 表示第二步才出现
export function playEnter(frame: HTMLElement, step?: number): void {
  const els = Array.from(frame.querySelectorAll<HTMLElement>('[data-enter]')).filter(
    (el) => step === undefined || stepOf(el) === step,
  )
  if (els.length === 0) return

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce) {
    els.forEach((el) => clearInlineEnter(el))
    return
  }

  els.forEach((el, i) => {
    const delay = Number(el.dataset.enterDelay ?? i * 70)
    const durationOverride = el.dataset.enterDuration ? Number(el.dataset.enterDuration) : undefined
    runEnter(el, delay, durationOverride)
  })
}

// 供 GUI 编辑器单次试播某个元素的入场动画
export function playEnterPreview(el: HTMLElement): void {
  const durationOverride = el.dataset.enterDuration ? Number(el.dataset.enterDuration) : undefined
  runEnter(el, 0, durationOverride)
}

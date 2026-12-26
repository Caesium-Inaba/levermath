import type { MoveEaseName } from './types'

const EASE_MAP: Record<MoveEaseName, string> = {
  smooth: 'cubic-bezier(.4,0,.2,1)',
  spring: 'cubic-bezier(.34,1.35,.64,1)',
  'ease-out': 'cubic-bezier(.16,1,.3,1)',
  linear: 'linear',
}
const DURATION = 650

function delta(el: HTMLElement): [number, number] {
  return [Number(el.dataset.moveX ?? 0), Number(el.dataset.moveY ?? 0)]
}

function easeOf(el: HTMLElement): string {
  const key = (el.dataset.moveEase || 'smooth') as MoveEaseName
  return EASE_MAP[key] ?? EASE_MAP.smooth
}

export function motionSteps(frame: HTMLElement): number[] {
  return Array.from(frame.querySelectorAll<HTMLElement>('[data-move-step]'))
    .map((el) => Number(el.dataset.moveStep))
    .filter((step) => Number.isInteger(step) && step > 1)
}

export function emphasisSteps(frame: HTMLElement): number[] {
  return Array.from(frame.querySelectorAll<HTMLElement>('[data-emphasis]'))
    .map((el) => Number(el.dataset.emphasisStep ?? 2))
    .filter((step) => Number.isInteger(step) && step > 1)
}

// 每次进帧前复位；从下一帧回看时直接显示平移后的最终位置。
export function setMotionState(frame: HTMLElement, finished: boolean): void {
  frame.querySelectorAll<HTMLElement>('[data-move-step]').forEach((el) => {
    el.getAnimations().forEach((animation) => animation.cancel())
    const [x, y] = delta(el)
    el.style.transform = finished ? `translate(${x}px, ${y}px)` : ''
  })
  frame.querySelectorAll<HTMLElement>('[data-emphasis]').forEach((el) => {
    el.getAnimations().forEach((animation) => animation.cancel())
    el.style.filter = ''
  })
}

async function animateMove(el: HTMLElement, fromStart: boolean): Promise<void> {
  const [x, y] = delta(el)
  const finish = `translate(${x}px, ${y}px)`
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced || typeof el.animate !== 'function') {
    el.style.transform = finish
    return
  }

  const duration = Number(el.dataset.moveDuration ?? DURATION)
  const startTransform = fromStart ? 'none' : getComputedStyle(el).transform
  el.getAnimations().forEach((animation) => animation.cancel())
  const animation = el.animate(
    [{ transform: startTransform }, { transform: finish }],
    { duration, easing: easeOf(el), fill: 'both' },
  )
  try {
    await animation.finished
    el.style.transform = finish
  } finally {
    animation.cancel()
  }
}

// 元素在当前帧已经可见，按 PgDn 才从原位平移到目标位置。
export async function playMotion(frame: HTMLElement, step: number): Promise<void> {
  const targets = Array.from(frame.querySelectorAll<HTMLElement>('[data-move-step]'))
    .filter((el) => Number(el.dataset.moveStep) === step)
  await Promise.all(targets.map((el) => animateMove(el, false)))
}

// 原地脉冲强调：不改动位置，只短暂放大并柔和提亮一次。
export async function playEmphasis(frame: HTMLElement, step: number): Promise<void> {
  const targets = Array.from(frame.querySelectorAll<HTMLElement>('[data-emphasis]'))
    .filter((el) => Number(el.dataset.emphasisStep ?? 2) === step)
  await Promise.all(targets.map((el) => playEmphasisPreview(el)))
}

export async function playMotionPreview(el: HTMLElement): Promise<void> {
  el.style.transform = ''
  await animateMove(el, true)
}

export async function playEmphasisPreview(el: HTMLElement): Promise<void> {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced || typeof el.animate !== 'function') return

  const baseTransform = el.style.transform && el.style.transform !== 'none'
    ? el.style.transform
    : ''
  const peakTransform = baseTransform ? `${baseTransform} scale(1.06)` : 'scale(1.06)'
  const restTransform = baseTransform || 'scale(1)'

  const animation = el.animate(
    [
      { transform: restTransform, filter: 'drop-shadow(0 0 0 rgba(0,0,0,0))' },
      { transform: peakTransform, filter: 'drop-shadow(0 0 12px color-mix(in srgb, var(--accent) 55%, transparent))' },
      { transform: restTransform, filter: 'drop-shadow(0 0 0 rgba(0,0,0,0))' },
    ],
    { duration: 540, easing: 'cubic-bezier(.22,.61,.36,1)' },
  )
  try {
    await animation.finished
  } catch {
    // 动画被取消时忽略
  } finally {
    animation.cancel()
    el.style.filter = ''
  }
}

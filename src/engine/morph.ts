import type { TransitionName } from './types'

const EASE = 'cubic-bezier(.22,.61,.36,1)'
const DURATION = 420
const TRANSITION_SET = new Set<TransitionName>([
  'morph',
  'crossfade',
  'slide-left',
  'lift',
  'wipe-x',
  'zoom-in',
  'none',
])

export function normalizeTransition(value?: string | null): TransitionName {
  if (value && TRANSITION_SET.has(value as TransitionName)) {
    return value as TransitionName
  }
  return 'morph'
}

export function keyedMap(frame: HTMLElement): Map<string, HTMLElement> {
  const map = new Map<string, HTMLElement>()
  frame.querySelectorAll<HTMLElement>('[data-k]').forEach((el) => {
    const k = el.dataset.k
    if (k) map.set(k, el)
  })
  return map
}

export function plainChildren(frame: HTMLElement, shared: Set<string>): HTMLElement[] {
  return Array.from(frame.children).filter((el) => {
    const k = (el as HTMLElement).dataset.k
    // 含 data-enter 的子树交给入场动画（在旧帧完全清场后由 Stage 启动），避免透明度叠加
    const hasEnter = el.hasAttribute('data-enter') || !!el.querySelector('[data-enter]')
    return (!k || !shared.has(k)) && !hasEnter
  }) as HTMLElement[]
}

// 退场帧需清场所有非共享元素（含已显示的 data-enter），但跳过本来就隐藏的步骤避免闪现
function outgoingChildren(frame: HTMLElement, shared: Set<string>): Array<{ el: HTMLElement; opacity: number }> {
  const list: Array<{ el: HTMLElement; opacity: number }> = []
  Array.from(frame.children).forEach((node) => {
    const el = node as HTMLElement
    const k = el.dataset.k
    if (k && shared.has(k)) return
    const opacity = Number.parseFloat(getComputedStyle(el).opacity)
    if (!Number.isFinite(opacity) || opacity <= 0.01) return
    // 先清掉可能未完结的入场动画，再从当前真实不透明度淡出到 0
    el.getAnimations().forEach((a) => a.cancel())
    list.push({ el, opacity })
  })
  return list
}

function finishAnimations(anims: Animation[], from: HTMLElement, to: HTMLElement): Promise<void> {
  return Promise.all(anims.map((a) => a.finished.catch(() => undefined))).then(() => {
    anims.forEach((a) => {
      try {
        a.cancel()
      } catch {
        // 元素可能已被移除，忽略
      }
    })
    from.style.zIndex = ''
    to.style.zIndex = ''
    from.style.background = ''
    to.style.background = ''
    from.style.display = 'none'
  })
}

// 帧间 morph：先利落退场旧帧非共享元素，再淡入新帧，彻底杜绝新旧文字重叠出重影。
// 位置与内容完全相同的共享元素（如页眉、横线）保持稳态不闪烁。
export function morphFrames(
  from: HTMLElement,
  to: HTMLElement,
  scale: number,
  duration = DURATION,
): Promise<void> {
  const ka = keyedMap(from)
  const kb = keyedMap(to)
  const shared = [...ka.keys()].filter((k) => kb.has(k))
  const sharedSet = new Set(shared)

  const outDur = Math.max(120, Math.round(duration * 0.4))
  const inDelay = outDur + 12
  const inDur = Math.max(160, Math.round(duration * 0.56))

  to.style.display = 'block'
  to.style.visibility = 'hidden'

  const pairs = shared.map((k) => {
    const A = ka.get(k)!
    const B = kb.get(k)!
    const ra = A.getBoundingClientRect()
    const rb = B.getBoundingClientRect()
    const dx = (rb.left - ra.left) / scale
    const dy = (rb.top - ra.top) / scale
    const dw = Math.abs(rb.width - ra.width) / scale
    const dh = Math.abs(rb.height - ra.height) / scale
    const scaling = A.hasAttribute('data-scale') && ra.width > 0 && rb.width > 0
    const samePlace = Math.abs(dx) < 2 && Math.abs(dy) < 2 && dw < 2 && dh < 2
    const sameContent = A.innerHTML.trim() === B.innerHTML.trim()
    return {
      A,
      B,
      dx,
      dy,
      sx: scaling ? rb.width / ra.width : 1,
      sy: scaling ? rb.height / ra.height : 1,
      scaling,
      staticMatch: samePlace && sameContent,
    }
  })

  to.style.visibility = ''

  const anims: Animation[] = []

  for (const p of pairs) {
    if (p.staticMatch) {
      // 位置与内容完全一致的共享元素（例如页眉、分割线），切换期间稳稳钉住不闪烁
      anims.push(
        p.A.animate([{ opacity: 0 }, { opacity: 0 }], { duration: inDelay + inDur, fill: 'both' }),
        p.B.animate([{ opacity: 1 }, { opacity: 1 }], { duration: inDelay + inDur, fill: 'both' }),
      )
      continue
    }

    const toTransform =
      `translate(${p.dx}px,${p.dy}px)` +
      (p.scaling ? ` scale(${p.sx},${p.sy})` : '')
    const fromTransform =
      `translate(${-p.dx}px,${-p.dy}px)` +
      (p.scaling ? ` scale(${1 / p.sx},${1 / p.sy})` : '')

    // 先退后进，避免两帧不同文案的标题在空中半透明交叉重影
    anims.push(
      p.A.animate(
        [{ transform: 'none', opacity: 1 }, { transform: toTransform, opacity: 0 }],
        { duration: outDur, easing: 'ease-out', fill: 'both' },
      ),
    )
    anims.push(
      p.B.animate(
        [{ transform: fromTransform, opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: inDur, delay: inDelay, easing: EASE, fill: 'both' },
      ),
    )
  }

  for (const item of outgoingChildren(from, sharedSet)) {
    anims.push(
      item.el.animate([{ opacity: item.opacity }, { opacity: 0 }], {
        duration: outDur,
        easing: 'ease-out',
        fill: 'both',
      }),
    )
  }

  for (const el of plainChildren(to, sharedSet)) {
    anims.push(
      el.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: inDur,
        delay: inDelay,
        easing: EASE,
        fill: 'both',
      }),
    )
  }

  return finishAnimations(anims, from, to)
}

// 统一切换调度：direction >= 0 表示前进翻页，< 0 表示回翻。
// 返回 Promise 供 Stage 在旧帧退场完成后再启动目标帧的 step=1 入场动画。
export function transitionFrames(
  from: HTMLElement,
  to: HTMLElement,
  scale: number,
  kind: TransitionName = 'morph',
  direction = 1,
  duration?: number,
): Promise<void> {
  const mode = normalizeTransition(kind)
  if (mode === 'none') {
    from.style.display = 'none'
    to.style.display = 'block'
    return Promise.resolve()
  }
  if (mode === 'morph') {
    return morphFrames(from, to, scale, duration ?? DURATION)
  }

  to.style.display = 'block'
  from.style.zIndex = '1'
  to.style.zIndex = '2'
  const anims: Animation[] = []
  const sign = direction >= 0 ? 1 : -1

  if (mode === 'crossfade') {
    const outDur = Math.round((duration ?? 380) * 0.44)
    const inDelay = outDur + 12
    const inDur = Math.round((duration ?? 380) * 0.56)
    anims.push(
      from.animate([{ opacity: 1 }, { opacity: 0 }], { duration: outDur, easing: 'ease-out', fill: 'both' }),
      to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: inDur, delay: inDelay, easing: EASE, fill: 'both' }),
    )
  } else if (mode === 'slide-left') {
    const d = duration ?? 420
    from.style.background = 'var(--bg)'
    to.style.background = 'var(--bg)'
    anims.push(
      from.animate(
        [{ transform: 'translateX(0%)' }, { transform: `translateX(${-sign * 100}%)` }],
        { duration: d, easing: EASE, fill: 'both' },
      ),
      to.animate(
        [{ transform: `translateX(${sign * 100}%)` }, { transform: 'translateX(0%)' }],
        { duration: d, easing: EASE, fill: 'both' },
      ),
    )
  } else if (mode === 'lift') {
    const outDur = Math.round((duration ?? 420) * 0.38)
    const inDelay = outDur + 12
    const inDur = Math.round((duration ?? 420) * 0.62)
    anims.push(
      from.animate(
        [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.985)' }],
        { duration: outDur, easing: 'ease-out', fill: 'both' },
      ),
      to.animate(
        [
          { opacity: 0, transform: `translateY(${sign * 18}px) scale(0.985)` },
          { opacity: 1, transform: 'none' },
        ],
        { duration: inDur, delay: inDelay, easing: EASE, fill: 'both' },
      ),
    )
  } else if (mode === 'wipe-x') {
    const d = duration ?? 460
    const startClip = sign >= 0 ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)'
    // 临时铺上舞台底色，擦除时像拉开不透明幕布覆盖上一页，避免透底叠字
    to.style.background = 'var(--bg)'
    anims.push(
      to.animate(
        [{ clipPath: startClip }, { clipPath: 'inset(0 0% 0 0%)' }],
        { duration: d, easing: EASE, fill: 'both' },
      ),
    )
  } else if (mode === 'zoom-in') {
    const outDur = Math.round((duration ?? 440) * 0.38)
    const inDelay = outDur + 12
    const inDur = Math.round((duration ?? 440) * 0.62)
    const fromEndScale = sign >= 0 ? 1.03 : 0.97
    const toStartScale = sign >= 0 ? 0.94 : 1.06
    anims.push(
      from.animate(
        [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: `scale(${fromEndScale})` }],
        { duration: outDur, easing: 'ease-out', fill: 'both' },
      ),
      to.animate(
        [{ opacity: 0, transform: `scale(${toStartScale})` }, { opacity: 1, transform: 'scale(1)' }],
        { duration: inDur, delay: inDelay, easing: EASE, fill: 'both' },
      ),
    )
  }

  return finishAnimations(anims, from, to)
}

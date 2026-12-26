export type TransitionName =
  | 'morph'
  | 'crossfade'
  | 'slide-left'
  | 'lift'
  | 'wipe-x'
  | 'zoom-in'
  | 'none'

export type EnterName =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'fade'
  | 'clip-left'
  | 'clip-up'
  | 'scale-in'
  | 'blur-in'
  | 'pop'

export type MoveEaseName = 'smooth' | 'spring' | 'ease-out' | 'linear'

export interface PresetOption<T extends string> {
  value: T
  label: string
}

export const TRANSITION_OPTIONS: readonly PresetOption<TransitionName>[] = [
  { value: 'morph', label: '共享元素（morph）' },
  { value: 'crossfade', label: '柔和淡化（crossfade）' },
  { value: 'slide-left', label: '横向轻推（slide-left）' },
  { value: 'lift', label: '微缩上浮（lift）' },
  { value: 'wipe-x', label: '横向擦除（wipe-x）' },
  { value: 'zoom-in', label: '聚焦放大（zoom-in）' },
  { value: 'none', label: '瞬切（none）' },
]

export const ENTER_OPTIONS: readonly PresetOption<EnterName>[] = [
  { value: 'up', label: '上移淡入（up）' },
  { value: 'down', label: '下移淡入（down）' },
  { value: 'left', label: '左移淡入（left）' },
  { value: 'right', label: '右移淡入（right）' },
  { value: 'fade', label: '原地淡入（fade）' },
  { value: 'clip-left', label: '书写擦入（clip-left）' },
  { value: 'clip-up', label: '自下揭开（clip-up）' },
  { value: 'scale-in', label: '微缩稳落（scale-in）' },
  { value: 'blur-in', label: '模糊聚焦（blur-in）' },
  { value: 'pop', label: '轻微弹出（pop）' },
]

export const MOVE_EASE_OPTIONS: readonly PresetOption<MoveEaseName>[] = [
  { value: 'smooth', label: '先快后缓（smooth）' },
  { value: 'spring', label: '微弹落位（spring）' },
  { value: 'ease-out', label: '柔和减速（ease-out）' },
  { value: 'linear', label: '匀速平移（linear）' },
]

export interface FrameSpec {
  /** 帧 id，只用于标识 */
  id: string
  /** 缩略图与目录里显示的名字 */
  name: string
  /** 帧内容，一段静态 HTML */
  html: string
  /** 可选跨帧切换预设，默认 morph */
  transition?: TransitionName
}

export interface StepState {
  /** 当前步在步骤序列中的 1-based 序号 */
  stepIndex: number
  /** 当前帧总步数 */
  stepCount: number
  /** 当前步数值（如 data-step="2"） */
  stepValue: number
}

export interface MorphOptions {
  duration?: number
  ease?: string
}

import type { DeckEditorHost, EditorController } from './types'

// 纯净放映版（LEVERMATH_EDITOR=0）占位实现：不引入编辑器 UI 与样式。
export function createEditor(_host: DeckEditorHost): EditorController | null {
  return null
}

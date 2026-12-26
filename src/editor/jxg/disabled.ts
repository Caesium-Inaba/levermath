import type { JxgScene } from './schema'

// 未启用内联 JSXGraph 编辑器时（选项 A：保持模板轻巧）的零体积占位实现。
export const JXG_INLINE_ENABLED = false

export function openJxgEditorModal(
  _initialScene: JxgScene | undefined,
  _onApply: (scene: JxgScene) => void,
): () => void {
  return () => undefined
}

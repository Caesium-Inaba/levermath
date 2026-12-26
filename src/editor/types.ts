import type { FrameSpec, TransitionName } from '../engine/types'

export interface DeckFramePatch {
  name?: string
  transition?: TransitionName
  html?: string
}

export interface DeckEdits {
  version: 1
  defaultTransition?: TransitionName
  order?: string[]
  deletedIds?: string[]
  frames: Record<string, DeckFramePatch>
}

export interface DeckEditorHost {
  root: HTMLElement
  stageWrap: HTMLElement
  stageEl: HTMLElement
  stageWidth: number
  stageHeight: number
  getBaseSpecs(): FrameSpec[]
  getSpecs(): FrameSpec[]
  getCurrentIndex(): number
  getDefaultTransition(): TransitionName
  getPristineAppHtml(): string
  getPristineAppClass(): string
  go(index: number): void
  setDefaultTransition(kind: TransitionName): void
  setEditing(on: boolean): void
  updateFrame(index: number, spec: FrameSpec, remount?: boolean): void
  replaceAllFrames(specs: FrameSpec[], targetIndex: number): void
  previewTransition(kind: TransitionName): void
  getScale(): number
  showToast(message: string): void
}

export interface EditorController {
  open(): void
  close(): void
  isOpen(): boolean
  sync(): void
  destroy(): void
}

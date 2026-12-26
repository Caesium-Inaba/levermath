import '../styles/widgets.css'
import { Stage } from './stage'
import { mountInteractives } from './interactive'
import { mountMath } from './math'
import { mountWidgets } from './widgets'
import { mountJxgScenes } from '@levermath-jxg-runtime'
import { playEnter } from './enter'
import { normalizeTransition } from './morph'
import { applyEditsToSpecs, readEmbeddedEdits } from '../editor/edits'
import { createEditor } from '@levermath-editor'
import type { EditorController } from '../editor/types'
import type { FrameSpec, StepState, TransitionName } from './types'

// 应用外壳：左侧关键帧总览、右侧舞台、底部工具条、全屏演示、可选编辑模式。
export class Deck {
  private stage: Stage
  private root: HTMLElement
  private stageWrap: HTMLElement
  private stageEl: HTMLElement
  private thumbsEl: HTMLElement
  private pageEl: HTMLElement
  private nameEl: HTMLElement
  private stepEl: HTMLElement
  private sideBtn: HTMLButtonElement
  private presentBtn: HTMLButtonElement
  private editBtn: HTMLButtonElement | null = null
  private licenseBtn: HTMLButtonElement
  private licenseBackdrop: HTMLElement | null = null
  private thumbs: HTMLElement[] = []
  private ready = false
  private editing = false
  private pristineAppHtml = ''
  private pristineAppClass = ''
  private baseSpecs: FrameSpec[] = []
  private specs: FrameSpec[] = []
  private defaultTransition: TransitionName = 'morph'
  private editor: EditorController | null = null

  constructor(root: HTMLElement) {
    this.root = root
    this.pristineAppHtml = root.innerHTML
    this.pristineAppClass = root.className
    root.classList.add('deck')

    const editButtonHtml = __LEVERMATH_EDITOR__
      ? '<button type="button" data-act="edit" title="编辑课件（Ctrl+E）">编辑</button>'
      : ''

    root.innerHTML = `
      <aside class="deck-side"><div class="deck-thumbs"></div></aside>
      <main class="deck-main">
        <div class="deck-stage-wrap"><div class="stage"></div></div>
        <div class="deck-bar">
          <div class="deck-bar-left">
            <button type="button" class="deck-bar-ghost" data-act="side" title="收起或展开侧栏">侧栏</button>
            <span class="deck-page"></span>
            <span class="deck-sep"></span>
            <span class="deck-name"></span>
            <span class="deck-step"></span>
          </div>
          <span class="deck-actions">
            <button type="button" data-act="prev">上一页</button>
            <button type="button" data-act="next">下一页</button>
            ${editButtonHtml}
            <button type="button" data-act="license" hidden>许可</button>
            <button type="button" data-act="present">演示</button>
          </span>
        </div>
      </main>`

    this.stageWrap = root.querySelector('.deck-stage-wrap')!
    this.stageEl = root.querySelector('.stage')!
    this.thumbsEl = root.querySelector('.deck-thumbs')!
    this.pageEl = root.querySelector('.deck-page')!
    this.nameEl = root.querySelector('.deck-name')!
    this.stepEl = root.querySelector('.deck-step')!
    this.sideBtn = root.querySelector('[data-act="side"]')!
    this.presentBtn = root.querySelector('[data-act="present"]')!
    this.editBtn = __LEVERMATH_EDITOR__ ? root.querySelector('[data-act="edit"]') : null
    this.licenseBtn = root.querySelector('[data-act="license"]')!

    this.stage = new Stage(this.stageEl, {
      onChange: (index, count) => this.sync(index, count),
      onStepChange: (state) => this.syncStep(state),
    })

    this.sideBtn.addEventListener('click', () => {
      const collapsed = this.root.classList.toggle('side-collapsed')
      this.sideBtn.textContent = collapsed ? '展开' : '侧栏'
      this.fit()
    })
    root.querySelector('[data-act="prev"]')!.addEventListener('click', () => this.stage.prev())
    root.querySelector('[data-act="next"]')!.addEventListener('click', () => this.stage.next())
    this.presentBtn.addEventListener('click', () => void this.togglePresent())

    if (__LEVERMATH_EDITOR__ && this.editBtn) {
      this.editBtn.addEventListener('click', () => this.toggleEdit())
    }

    this.setupLicenseModal()

    document.addEventListener('fullscreenchange', () => {
      const on = document.fullscreenElement === this.root
      if (on && this.editing) this.setEditorOpen(false)
      this.root.classList.toggle('presenting', on)
      this.presentBtn.textContent = on ? '退出演示' : '演示'
      if (on) this.closeLicenseModal()
      this.fit()
    })

    new ResizeObserver(() => {
      this.fit()
      this.editor?.sync()
    }).observe(this.stageWrap)
    this.bindKeys()
  }

  mount(specs: FrameSpec[]): this {
    this.baseSpecs = specs.map((s) => ({ ...s }))
    const embedded = readEmbeddedEdits()
    if (embedded?.defaultTransition) {
      this.defaultTransition = normalizeTransition(embedded.defaultTransition)
    }
    this.stage.setDefaultTransition(this.defaultTransition)
    this.specs = applyEditsToSpecs(this.baseSpecs, embedded)

    this.stage.mount(this.specs)
    // 缩略图是克隆出来的，公式与小组件初始态要在克隆之前渲染
    mountMath(this.stageEl)
    mountWidgets(this.stageEl)
    this.rebuildAllThumbs()

    this.fit()
    this.ready = true
    mountInteractives(this.stage.frameEls[0])
    mountJxgScenes(this.stage.frameEls[0])
    if (!this.editing) playEnter(this.stage.frameEls[0], 1)
    this.sync(this.stage.index, this.stage.count)
    this.syncStep(this.stage.stepState())
    return this
  }

  private buildThumbElement(frame: HTMLElement, i: number): HTMLElement {
    const thumb = document.createElement('button')
    thumb.type = 'button'
    thumb.className = 'thumb'
    thumb.dataset.index = String(i)
    const label = frame.dataset.name ?? `第 ${i + 1} 帧`
    thumb.setAttribute('aria-label', label)
    thumb.title = label

    const inner = document.createElement('div')
    inner.className = 'thumb-inner'
    const clone = frame.cloneNode(true) as HTMLElement
    clone.style.display = 'block'
    clone.removeAttribute('data-frame')
    inner.appendChild(clone)

    thumb.appendChild(inner)
    thumb.addEventListener('click', () => this.stage.go(i))
    return thumb
  }

  private rebuildAllThumbs(): void {
    this.thumbsEl.innerHTML = ''
    this.thumbs = []
    this.stage.frameEls.forEach((frame, i) => {
      const thumb = this.buildThumbElement(frame, i)
      this.thumbsEl.appendChild(thumb)
      this.thumbs.push(thumb)
    })
    this.thumbs.forEach((t, i) => t.classList.toggle('active', i === this.stage.index))
  }

  private rebuildThumb(index: number): void {
    const frame = this.stage.frameEls[index]
    const oldThumb = this.thumbs[index]
    if (!frame || !oldThumb) return
    const nextThumb = this.buildThumbElement(frame, index)
    nextThumb.classList.toggle('active', index === this.stage.index)
    oldThumb.replaceWith(nextThumb)
    this.thumbs[index] = nextThumb
  }

  private sync(index: number, count: number): void {
    const pad = (n: number) => String(n).padStart(2, '0')
    this.pageEl.textContent = `${pad(index + 1)} / ${pad(count)}`
    this.nameEl.textContent = this.specs[index]?.name ?? ''
    this.thumbs.forEach((t, i) => t.classList.toggle('active', i === index))
    // 目标帧此时已显示，可以安全地给隐藏时无法测量的交互组件与声明式几何初始化；
    // 第 1 步入场动画统一交由 Stage 在旧帧退场后启动，避免抢跑产生叠影。
    if (this.ready) {
      mountInteractives(this.stage.frameEls[index])
      mountJxgScenes(this.stage.frameEls[index])
      this.editor?.sync()
    }
  }

  private syncStep(state: StepState): void {
    if (state.stepCount > 1) {
      this.stepEl.textContent = `步 ${state.stepIndex} / ${state.stepCount}`
      this.stepEl.hidden = false
    } else {
      this.stepEl.textContent = ''
      this.stepEl.hidden = true
    }
  }

  private fit(): void {
    const rect = this.stageWrap.getBoundingClientRect()
    const pad = this.root.classList.contains('presenting') ? 0 : 24
    const w = Math.max(0, rect.width - pad * 2)
    const h = Math.max(0, rect.height - pad * 2)
    const s = Math.min(w / this.stage.width, h / this.stage.height)
    this.stageEl.style.transform = `scale(${Math.max(0.05, s)})`
  }

  private currentScale(): number {
    const w = this.stageEl.getBoundingClientRect().width || this.stage.width
    return w / this.stage.width
  }

  private async togglePresent(): Promise<void> {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined)
      return
    }
    await this.root.requestFullscreen().catch(() => undefined)
  }

  private ensureEditor(): EditorController | null {
    if (!__LEVERMATH_EDITOR__) return null
    if (!this.editor) {
      this.editor = createEditor({
        root: this.root,
        stageWrap: this.stageWrap,
        stageEl: this.stageEl,
        stageWidth: this.stage.width,
        stageHeight: this.stage.height,
        getBaseSpecs: () => this.baseSpecs,
        getSpecs: () => this.specs,
        getCurrentIndex: () => this.stage.index,
        getDefaultTransition: () => this.defaultTransition,
        getPristineAppHtml: () => this.pristineAppHtml,
        getPristineAppClass: () => this.pristineAppClass,
        go: (index) => this.stage.go(index),
        setDefaultTransition: (kind) => {
          this.defaultTransition = kind
          this.stage.setDefaultTransition(kind)
        },
        setEditing: (on) => {
          this.editing = on
          if (this.editBtn) {
            this.editBtn.textContent = on ? '完成编辑' : '编辑'
            this.editBtn.classList.toggle('active', on)
          }
          this.stage.setEditing(on)
          requestAnimationFrame(() => this.fit())
        },
        updateFrame: (index, spec, remount = true) => {
          this.specs[index] = { ...spec }
          if (remount) {
            const frame = this.stage.replaceFrameContent(index, this.specs[index])
            if (frame) {
              mountMath(frame)
              mountWidgets(frame)
              mountInteractives(frame)
              mountJxgScenes(frame)
            }
          } else {
            const frame = this.stage.frameEls[index]
            if (frame) {
              frame.dataset.name = spec.name
              if (spec.transition) frame.dataset.transition = spec.transition
              else frame.removeAttribute('data-transition')
            }
            this.syncStep(this.stage.stepState())
          }
          this.rebuildThumb(index)
          this.nameEl.textContent = this.specs[this.stage.index]?.name ?? ''
        },
        replaceAllFrames: (specs, targetIndex) => {
          this.specs = specs.map((s) => ({ ...s }))
          this.stage.replaceAllFrames(this.specs, targetIndex)
          mountMath(this.stageEl)
          mountWidgets(this.stageEl)
          this.rebuildAllThumbs()
          mountInteractives(this.stage.frameEls[this.stage.index])
          mountJxgScenes(this.stage.frameEls[this.stage.index])
          this.sync(this.stage.index, this.stage.count)
          this.syncStep(this.stage.stepState())
        },
        previewTransition: (kind) => this.stage.previewTransition(kind),
        getScale: () => this.currentScale(),
        showToast: (message) => this.showToast(message),
      })
    }
    return this.editor
  }

  private setEditorOpen(on: boolean): void {
    const ed = this.ensureEditor()
    if (!ed) return
    if (on) ed.open()
    else ed.close()
  }

  private toggleEdit(): void {
    if (!__LEVERMATH_EDITOR__) return
    const ed = this.ensureEditor()
    if (!ed) return
    if (ed.isOpen()) ed.close()
    else ed.open()
  }

  private setupLicenseModal(): void {
    const lic = document.getElementById('levermath-licenses') as HTMLDetailsElement | null
    if (!lic) return
    this.licenseBtn.hidden = false
    // 启动后由工具条按钮接管，不再常驻浮在左下角遮挡缩略图
    lic.removeAttribute('open')
    lic.dataset.managed = '1'
    this.licenseBtn.addEventListener('click', () => {
      const opening = lic.getAttribute('data-modal-open') !== '1'
      if (opening) this.openLicenseModal(lic)
      else this.closeLicenseModal()
    })
    lic.addEventListener('toggle', () => {
      if (!lic.open && lic.getAttribute('data-modal-open') === '1') {
        this.closeLicenseModal()
      }
    })
  }

  private openLicenseModal(lic: HTMLDetailsElement): void {
    if (!this.licenseBackdrop) {
      const bd = document.createElement('div')
      bd.className = 'lm-lic-backdrop'
      bd.dataset.lmRuntime = '1'
      bd.addEventListener('click', () => this.closeLicenseModal())
      document.body.appendChild(bd)
      this.licenseBackdrop = bd
    }
    lic.setAttribute('open', '')
    lic.setAttribute('data-modal-open', '1')
  }

  private closeLicenseModal(): void {
    const lic = document.getElementById('levermath-licenses')
    if (lic) {
      lic.removeAttribute('open')
      lic.removeAttribute('data-modal-open')
    }
    this.licenseBackdrop?.remove()
    this.licenseBackdrop = null
  }

  private toastTimer = 0
  private showToast(message: string): void {
    document.querySelectorAll('.lm-ed-toast').forEach((n) => n.remove())
    const toast = document.createElement('div')
    toast.className = 'lm-ed-toast'
    toast.dataset.lmRuntime = '1'
    toast.textContent = message
    document.body.appendChild(toast)
    window.clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => toast.remove(), 2600)
  }

  private bindKeys(): void {
    document.addEventListener(
      'keydown',
      (e) => {
        const t = e.target as HTMLElement | null
        const tag = t?.tagName?.toLowerCase() ?? ''
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) return

        if (e.key === 'Escape' && document.getElementById('levermath-licenses')?.getAttribute('data-modal-open') === '1') {
          e.preventDefault()
          this.closeLicenseModal()
          return
        }

        if (__LEVERMATH_EDITOR__ && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
          e.preventDefault()
          this.toggleEdit()
          return
        }

        if (this.editing) return

        // 焦点位于交互小组件按钮内时，把 Space 留给小组件本身触发
        if (e.key === ' ' && t?.closest('[data-widget]')) return

        if (e.key === 'PageDown' || e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ') {
          e.preventDefault()
          this.stage.next()
        } else if (e.key === 'PageUp' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault()
          this.stage.prev()
        }
      },
      true,
    )
  }
}

import { ref } from 'vue'

export interface ResizableOptions {
  /** localStorage 持久化键。 */
  storageKey: string
  /** 初始宽度（px）。 */
  initial: number
  min: number
  max: number
  /** 右侧面板：拖拽左边缘向左 → 宽度增大（delta 取反）。 */
  invert?: boolean
}

/**
 * 可拖拽调宽的面板宽度状态（pointer events，宽度持久化到 localStorage）。
 * 用法：模板中拖拽手柄 `@pointerdown="rs.onDown"`，面板 `:style="{ width: rs.width + 'px' }"`。
 */
export function useResizable(opts: ResizableOptions) {
  const clamp = (w: number) => Math.min(opts.max, Math.max(opts.min, w))

  const stored = Number(localStorage.getItem(opts.storageKey))
  const width = ref(clamp(Number.isFinite(stored) ? stored : opts.initial))

  let dragging = false
  let startX = 0
  let startW = 0

  function onMove(e: PointerEvent) {
    if (!dragging) return
    const delta = e.clientX - startX
    width.value = clamp(startW + (opts.invert ? -delta : delta))
  }
  function onUp() {
    dragging = false
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    localStorage.setItem(opts.storageKey, String(width.value))
  }
  function onDown(e: PointerEvent) {
    dragging = true
    startX = e.clientX
    startW = width.value
    e.preventDefault()
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return { width, onDown }
}

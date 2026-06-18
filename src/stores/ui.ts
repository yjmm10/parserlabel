import { defineStore } from 'pinia'
import { ref } from 'vue'

/** 画布最小缩放（相对 PDF point 1:1）。 */
export const CANVAS_ZOOM_MIN = 0.05
/** 画布最大缩放。 */
export const CANVAS_ZOOM_MAX = 12

export function clampCanvasZoom(z: number): number {
  return Math.min(CANVAS_ZOOM_MAX, Math.max(CANVAS_ZOOM_MIN, z))
}

/** UI 偏好（缩放、面板显隐、帮助浮层）。 */
export const useUiStore = defineStore('ui', () => {
  /** 画布缩放（相对 1:1 PDF point 视图）。 */
  const zoom = ref(1)
  /** 是否显示快捷键帮助浮层。 */
  const showShortcutHelp = ref(false)
  /** 是否显示页内网格辅助线。 */
  const showGrid = ref(false)

  function setZoom(z: number) {
    zoom.value = clampCanvasZoom(z)
  }
  function zoomIn() {
    setZoom(zoom.value * 1.2)
  }
  function zoomOut() {
    setZoom(zoom.value / 1.2)
  }
  function resetZoom() {
    setZoom(1)
  }
  function toggleShortcutHelp() {
    showShortcutHelp.value = !showShortcutHelp.value
  }

  return { zoom, showShortcutHelp, showGrid, setZoom, zoomIn, zoomOut, resetZoom, toggleShortcutHelp }
})

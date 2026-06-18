import { onBeforeUnmount, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { useAnnotationStore } from '@/stores/annotation'
import { useTaskStore } from '@/stores/task'
import { useUiStore } from '@/stores/ui'
import { useProjectConfigStore } from '@/stores/projectConfig'
import type { TaskType, TitleLevel } from '@/types/enums'
import { bboxDeleteTarget } from '@/utils/annotationPermissions'

export interface ShortcutHandlers {
  onPrev: () => void
  onNext: () => void
  onToggleHelp: () => void
  getDoubleColumn?: () => boolean
}

const TASK_BY_FKEY: Record<string, TaskType> = {
  F1: 'layout',
  F2: 'reading',
  F3: 'title',
  F4: 'table',
  F5: 'ocr',
  F6: 'crosspage',
}

/** 是否在文本输入元素中（此时禁用快捷键，避免与打字冲突）。 */
function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    el.isContentEditable
  )
}

/**
 * 全局快捷键注册（作用域分发）。
 * - 方案 A：F1–F6 切任务；数字键留给各 DLA 子任务内操作。
 * - 输入框聚焦时不触发（Ctrl 系列仍允许撤销等）。
 */
export function useShortcuts(handlers: ShortcutHandlers) {
  const annotation = useAnnotationStore()
  const task = useTaskStore()
  const ui = useUiStore()
  const projectConfig = useProjectConfigStore()

  function onKey(e: KeyboardEvent) {
    const typing = isTypingTarget(e.target)
    const key = e.key

    // Ctrl 系列始终可用（含输入态撤销）。
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z' || key === 'Z') {
        e.preventDefault()
        const label = e.shiftKey ? annotation.redo() : annotation.undo()
        if (label) {
          ElMessage({
            message: (e.shiftKey ? '重做：' : '撤销：') + label,
            type: 'info',
            duration: 1200,
            showClose: false,
          })
        }
        return
      }
      return
    }

    if (typing) return

    if (key === '?' || (e.shiftKey && key === '/')) {
      handlers.onToggleHelp()
      return
    }
    if (key === 'Escape') {
      annotation.select(null)
      return
    }
    if (key === 'PageUp') {
      e.preventDefault()
      handlers.onPrev()
      return
    }
    if (key === 'PageDown') {
      e.preventDefault()
      handlers.onNext()
      return
    }
    if (key === 'Delete' || key === 'Backspace') {
      const target = bboxDeleteTarget(task.active, annotation.selectedTableCellId)
      if (!target || !annotation.selectedId) return
      e.preventDefault()
      if (target === 'table-cell') {
        annotation.removeSelectedTableCell()
      } else {
        annotation.removeSelected()
      }
      return
    }

    // Tab / Shift+Tab：按阅读顺序（无则按位置）循环选中元素。
    if (key === 'Tab') {
      e.preventDefault()
      const ordered =
        annotation.rankedElements.length > 0
          ? annotation.rankedElements
          : [...annotation.elements].sort(
              (a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0],
            )
      if (!ordered.length) return
      const cur = annotation.selectedId
      let idx = ordered.findIndex((e) => e.id === cur)
      if (idx === -1) idx = 0
      else idx = e.shiftKey ? (idx - 1 + ordered.length) % ordered.length : (idx + 1) % ordered.length
      annotation.select(ordered[idx].id)
      return
    }

    // F1–F6：切换标注任务。
    if (TASK_BY_FKEY[key]) {
      e.preventDefault()
      task.setActive(TASK_BY_FKEY[key])
      ui.showShortcutHelp = false
      return
    }

    // 数字键 / 任务专属键：仅当前任务处理，避免跨任务副作用。
    if (task.active === 'title') {
      const sorted = [...projectConfig.config.title.levels].sort((a, b) => a.level - b.level)
      const multi = annotation.selectedIds
      const single = annotation.hoveredId ?? annotation.selectedId
      const applyLevel = (level: TitleLevel) => {
        if (multi.length > 1) {
          if (level == null) multi.forEach((id) => annotation.setTitleLevel(id, null))
          else annotation.bulkSetTitleLevel(multi, level)
        } else if (single) {
          annotation.setTitleLevel(single, level)
        }
      }
      if (key === '~' || key === '`') {
        e.preventDefault()
        applyLevel(null)
      } else if (key >= '1' && key <= '9') {
        const idx = Number(key) - 1
        if (idx < sorted.length) {
          e.preventDefault()
          applyLevel(sorted[idx].level)
        }
      }
      return
    }

    if (task.active === 'reading' && /^[0-6]$/.test(key)) {
      e.preventDefault()
      if (key === '0') {
        const id = annotation.hoveredId ?? annotation.selectedId
        if (id) annotation.removeFromOrder(id)
      } else if (key === '1') {
        annotation.autoAssignRanks(handlers.getDoubleColumn?.() ?? false)
      }
      return
    }

    if (task.active === 'layout' && key >= '1' && key <= '9') {
      const cls = projectConfig.config.layout.classes.find((c) => c.hotkey === key)
      if (cls) {
        e.preventDefault()
        if (annotation.selectedIds.length > 1) {
          annotation.bulkSetType(annotation.selectedIds, cls.id)
        } else {
          const targetId = annotation.hoveredId ?? annotation.selectedId
          if (targetId) annotation.setElementType(targetId, cls.id)
        }
      }
      return
    }

    if (task.active === 'table' && key >= '1' && key <= '9') {
      const containerId = annotation.selectedId
      const cellId = annotation.selectedTableCellId
      if (containerId && cellId) {
        const cellClass = projectConfig.config.table.cellClasses.find((c) => c.hotkey === key)
        if (cellClass) {
          e.preventDefault()
          annotation.setTableCellType(containerId, cellId, cellClass.id)
        }
      }
      return
    }

    if (key === 'r' || key === 'R') {
      if (task.active !== 'reading') task.setActive('reading')
    }
  }

  onMounted(() => window.addEventListener('keydown', onKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
}

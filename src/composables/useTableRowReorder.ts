import { ref, type Ref } from 'vue'

/** 将数组中一项从 from 移到 to（基于当前下标，先删后插）。 */
export function moveArrayItem<T>(arr: T[], from: number, to: number): void {
  if (from === to || from < 0 || to < 0 || from >= arr.length || to >= arr.length) return
  const [item] = arr.splice(from, 1)
  arr.splice(to, 0, item)
}

function rowIndexAtPoint(tableRoot: HTMLElement, clientY: number): number | null {
  const rows = tableRoot.querySelectorAll('.el-table__body-wrapper tbody tr')
  for (let i = 0; i < rows.length; i++) {
    const rect = rows[i].getBoundingClientRect()
    if (clientY >= rect.top && clientY <= rect.bottom) return i
  }
  return null
}

/**
 * el-table 行拖拽排序：在拖拽手柄上按下，上下移动后松开完成重排。
 * tableRoot 为包裹 el-table 的容器（用于命中 tbody 行）。
 */
export function useTableRowReorder(
  tableRoot: Ref<HTMLElement | null | undefined>,
  onReorder: (from: number, to: number) => void,
) {
  const draggingIndex = ref<number | null>(null)
  const overIndex = ref<number | null>(null)

  function onHandleMouseDown(index: number, e: MouseEvent) {
    e.preventDefault()
    e.stopPropagation()
    const root = tableRoot.value
    if (!root) return

    draggingIndex.value = index
    overIndex.value = index

    const onMove = (ev: MouseEvent) => {
      const hit = rowIndexAtPoint(root, ev.clientY)
      if (hit != null) overIndex.value = hit
    }

    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''

      const from = draggingIndex.value
      const to = overIndex.value
      draggingIndex.value = null
      overIndex.value = null

      if (from != null && to != null && from !== to) {
        onReorder(from, to)
      }
    }

    document.body.style.cursor = 'grabbing'
    document.body.style.userSelect = 'none'
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  function rowClassName({ rowIndex }: { rowIndex: number }) {
    const parts = ['config-sortable-row']
    if (draggingIndex.value === rowIndex) parts.push('is-dragging')
    if (overIndex.value === rowIndex && draggingIndex.value !== rowIndex) parts.push('is-drop-target')
    return parts.join(' ')
  }

  return { draggingIndex, overIndex, onHandleMouseDown, rowClassName }
}

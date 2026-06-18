import type { TaskType } from '@/types/enums'

/** 当前任务下 Delete 可删除的 bbox 类型；null 表示不可删除。 */
export type BboxDeleteTarget = 'layout-element' | 'table-cell'

/**
 * F1 版面检测：可删除顶层元素框。
 * F4 表格单元格：仅可删除选中的细粒度子框（不可删容器）。
 * 其余任务（阅读顺序/标题/文本识别/跨页）不可删除 bbox。
 */
export function bboxDeleteTarget(
  task: TaskType,
  selectedTableCellId: string | null,
): BboxDeleteTarget | null {
  if (task === 'layout') return 'layout-element'
  if (task === 'table' && selectedTableCellId) return 'table-cell'
  return null
}

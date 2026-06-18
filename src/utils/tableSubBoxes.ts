import type { TableTaskConfig } from '@/types/projectConfig'
import type { BBox, Element, TableCell } from '@/types/models'
import { computeDrawBbox, type SnapResult } from '@/utils/geometry'

/** OCR / 表格任务中的可交互框（顶层元素或容器内细粒度框）。 */
export interface SubBoxDisplayItem {
  /** Konva 节点与选中态用的唯一键。 */
  key: string
  parentId: string | null
  cellId: string | null
  bbox: BBox
  type: string
  text?: string
}

export function isTableContainerType(config: TableTaskConfig, typeId: string): boolean {
  return config.containerTypes.includes(typeId)
}

export function isTableCellType(config: TableTaskConfig, typeId: string): boolean {
  return config.cellClasses.some((c) => c.id === typeId)
}

export function normalizeCellType(cell: TableCell, fallback = 'cell'): string {
  return (cell.type ?? fallback).trim() || fallback
}

/** 容器内是否存在可展示的细粒度子框。 */
export function hasActiveSubBoxes(el: Element, config: TableTaskConfig): boolean {
  if (!isTableContainerType(config, el.type)) return false
  if (!el.cells?.length) return false
  return el.cells.some((c) => isTableCellType(config, normalizeCellType(c)))
}

/** F5：有子框则展示子框，否则展示顶层元素。 */
export function getOcrDisplayItems(
  elements: Element[],
  config: TableTaskConfig,
): SubBoxDisplayItem[] {
  const items: SubBoxDisplayItem[] = []
  for (const el of elements) {
    if (hasActiveSubBoxes(el, config)) {
      for (const cell of el.cells!) {
        const type = normalizeCellType(cell)
        if (!isTableCellType(config, type)) continue
        items.push({
          key: `${el.id}:${cell.id}`,
          parentId: el.id,
          cellId: cell.id,
          bbox: cell.bbox,
          type,
          text: cell.text,
        })
      }
      continue
    }
    items.push({
      key: el.id,
      parentId: null,
      cellId: null,
      bbox: el.bbox,
      type: el.type,
      text: el.text,
    })
  }
  return items
}

export function findOcrDisplayItem(
  elements: Element[],
  config: TableTaskConfig,
  key: string,
): SubBoxDisplayItem | null {
  return getOcrDisplayItems(elements, config).find((i) => i.key === key) ?? null
}

export function resolveDefaultCellType(config: TableTaskConfig): string {
  if (config.cellClasses.some((c) => c.id === config.defaultCellType)) {
    return config.defaultCellType
  }
  return config.cellClasses[0]?.id ?? 'cell'
}

/** 命中细粒度子框（取面积最小者）。 */
export function hitTableSubCellAt(
  elements: Element[],
  config: TableTaskConfig,
  x: number,
  y: number,
  /** 为 true 时仅命中框内部（不含边线），便于在相邻单元格缝隙/边线上绘制。 */
  interiorOnly = false,
): { parentId: string; cellId: string } | null {
  let best: { parentId: string; cellId: string } | null = null
  let bestArea = Infinity
  const inset = interiorOnly ? 1 : 0
  for (const el of elements) {
    if (!isTableContainerType(config, el.type) || !el.cells?.length) continue
    for (const cell of el.cells) {
      const typeId = normalizeCellType(cell, resolveDefaultCellType(config))
      if (!isTableCellType(config, typeId)) continue
      const [x1, y1, x2, y2] = cell.bbox
      if (interiorOnly) {
        if (x <= x1 + inset || x >= x2 - inset || y <= y1 + inset || y >= y2 - inset) continue
      } else if (x < x1 || x > x2 || y < y1 || y > y2) {
        continue
      }
      const a = (x2 - x1) * (y2 - y1)
      if (a < bestArea) {
        bestArea = a
        best = { parentId: el.id, cellId: cell.id }
      }
    }
  }
  return best
}

/** 命中容器元素（取面积最小者）。 */
export function hitTableContainerAt(
  elements: Element[],
  config: TableTaskConfig,
  x: number,
  y: number,
): Element | null {
  let best: Element | null = null
  let bestArea = Infinity
  for (const el of elements) {
    if (!isTableContainerType(config, el.type)) continue
    const [x1, y1, x2, y2] = el.bbox
    if (x < x1 || x > x2 || y < y1 || y > y2) continue
    const a = (x2 - x1) * (y2 - y1)
    if (a < bestArea) {
      bestArea = a
      best = el
    }
  }
  return best
}

export { clipBBoxToContainer, constrainDrawBBoxInContainer } from '@/utils/geometry'

export function bboxOverlapArea(a: BBox, b: BBox): number {
  const cx1 = Math.max(a[0], b[0])
  const cy1 = Math.max(a[1], b[1])
  const cx2 = Math.min(a[2], b[2])
  const cy2 = Math.min(a[3], b[3])
  if (cx2 <= cx1 || cy2 <= cy1) return 0
  return (cx2 - cx1) * (cy2 - cy1)
}

/** 新框与已有细粒度框是否显著重叠（用于拒绝嵌套/覆盖绘制）。 */
export function overlapsExistingTableCell(
  bbox: BBox,
  cells: TableCell[] | undefined,
  minOverlapArea = 16,
): boolean {
  for (const cell of cells ?? []) {
    if (bboxOverlapArea(bbox, cell.bbox) >= minOverlapArea) return true
  }
  return false
}

/** 表格细粒度框绘制（复用 geometry.computeDrawBbox，clipBounds = 容器）。 */
export function computeTableCellDrawBbox(
  anchorX: number,
  anchorY: number,
  pointerX: number,
  pointerY: number,
  containerBbox: BBox,
  siblingBboxes: BBox[],
  pageW: number,
  pageH: number,
  options: {
    clipToContainer: boolean
    snapDisabled: boolean
    threshold: number
  },
): SnapResult {
  return computeDrawBbox(anchorX, anchorY, pointerX, pointerY, {
    snapTargets: siblingBboxes,
    pageW,
    pageH,
    threshold: options.threshold,
    snapDisabled: options.snapDisabled,
    clipBounds: options.clipToContainer ? containerBbox : undefined,
  })
}

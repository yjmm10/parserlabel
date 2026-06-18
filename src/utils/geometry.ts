import type { BBox, Element } from '@/types/models'

/** 规范化 bbox：保证 x2>x1、y2>y1（拖拽方向任意时使用）。 */
export function normalizeBBox(x1: number, y1: number, x2: number, y2: number): BBox {
  return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]
}

/** 把 bbox 限制在页面范围内。 */
export function clampBBox(bbox: BBox, pageW: number, pageH: number): BBox {
  const [x1, y1, x2, y2] = bbox
  return [
    Math.max(0, Math.min(x1, pageW)),
    Math.max(0, Math.min(y1, pageH)),
    Math.max(0, Math.min(x2, pageW)),
    Math.max(0, Math.min(y2, pageH)),
  ]
}

export function bboxWidth(b: BBox): number {
  return b[2] - b[0]
}

export function bboxHeight(b: BBox): number {
  return b[3] - b[1]
}

export function bboxArea(b: BBox): number {
  return bboxWidth(b) * bboxHeight(b)
}

export function bboxCenter(b: BBox): [number, number] {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]
}

export function pointInBBox(x: number, y: number, b: BBox): boolean {
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]
}

/** 吸附辅助线（吸附命中的目标线坐标，PDF point）。 */
export interface SnapGuides {
  vLines: number[]
  hLines: number[]
}
export interface SnapResult {
  bbox: BBox
  guides: SnapGuides
}

/**
 * 智能对齐吸附：把移动/绘制中的 bbox 的左/右/上/下边与中心，
 * 与其它元素框的对应边、页面中线/边缘在阈值内吸附对齐。
 * threshold 为 PDF point；调用方按当前缩放换算成固定屏幕像素（如 6px / scale）。
 */
export function snapBBox(
  bbox: BBox,
  others: BBox[],
  pageW: number,
  pageH: number,
  threshold = 6,
  /** 吸附边界（默认整页）；表格单元格绘制时传入容器 bbox。 */
  snapBounds?: BBox,
): SnapResult {
  const [x1, y1, x2, y2] = bbox
  const cx = (x1 + x2) / 2
  const cy = (y1 + y2) / 2

  const { vTargets, hTargets } = collectSnapTargets(others, pageW, pageH, snapBounds)

  const myV = [x1, x2, cx]
  const myH = [y1, y2, cy]
  let bestDx = threshold + 1
  let bestDy = threshold + 1
  let guideX: number | null = null
  let guideY: number | null = null

  for (const t of vTargets) {
    for (const m of myV) {
      const d = t - m
      if (Math.abs(d) <= threshold && Math.abs(d) < Math.abs(bestDx)) {
        bestDx = d
        guideX = t
      }
    }
  }
  for (const t of hTargets) {
    for (const m of myH) {
      const d = t - m
      if (Math.abs(d) <= threshold && Math.abs(d) < Math.abs(bestDy)) {
        bestDy = d
        guideY = t
      }
    }
  }

  let nx1 = x1
  let ny1 = y1
  let nx2 = x2
  let ny2 = y2
  const vLines: number[] = []
  const hLines: number[] = []
  if (Math.abs(bestDx) <= threshold && guideX != null) {
    nx1 += bestDx
    nx2 += bestDx
    vLines.push(guideX)
  }
  if (Math.abs(bestDy) <= threshold && guideY != null) {
    ny1 += bestDy
    ny2 += bestDy
    hLines.push(guideY)
  }
  return { bbox: [nx1, ny1, nx2, ny2], guides: { vLines, hLines } }
}

/** 调整框时仅计算吸附辅助线（不修改 bbox）。 */
export function snapGuidesForBBox(
  bbox: BBox,
  others: BBox[],
  pageW: number,
  pageH: number,
  threshold = 6,
  snapBounds?: BBox,
): SnapGuides {
  return snapBBox(bbox, others, pageW, pageH, threshold, snapBounds).guides
}

function collectSnapTargets(
  others: BBox[],
  pageW: number,
  pageH: number,
  snapBounds?: BBox,
): { vTargets: number[]; hTargets: number[] } {
  const [bx1, by1, bx2, by2] = snapBounds ?? [0, 0, pageW, pageH]
  const vTargets: number[] = [bx1, bx2, (bx1 + bx2) / 2]
  const hTargets: number[] = [by1, by2, (by1 + by2) / 2]
  for (const o of others) {
    vTargets.push(o[0], o[2], (o[0] + o[2]) / 2)
    hTargets.push(o[1], o[3], (o[1] + o[3]) / 2)
  }
  return { vTargets, hTargets }
}

/** 绘制时单轴吸附：跳过会使框宽/高塌缩的参考线（距锚点不足 minSpan）。 */
function snapScalarForDraw(
  anchor: number,
  pointer: number,
  targets: number[],
  threshold: number,
  minSpan = 4,
): { value: number; guide: number | null } {
  let bestD = threshold + 1
  let guide: number | null = null
  for (const t of targets) {
    if (Math.abs(t - anchor) < minSpan) continue
    const d = t - pointer
    if (Math.abs(d) <= threshold && Math.abs(d) < Math.abs(bestD)) {
      bestD = d
      guide = t
    }
  }
  if (Math.abs(bestD) <= threshold) {
    return { value: pointer + bestD, guide }
  }
  return { value: pointer, guide: null }
}

/**
 * 拖拽绘制时的吸附：锚点（按下位置）固定，仅对当前指针角吸附对齐。
 * 与 snapBBox（整体平移）不同，避免用户松手后框尺寸/起点被意外改写。
 */
export function snapDrawBBox(
  anchorX: number,
  anchorY: number,
  pointerX: number,
  pointerY: number,
  others: BBox[],
  pageW: number,
  pageH: number,
  threshold = 6,
  snapBounds?: BBox,
): SnapResult {
  const { vTargets, hTargets } = collectSnapTargets(others, pageW, pageH, snapBounds)
  const sx = snapScalarForDraw(anchorX, pointerX, vTargets, threshold)
  const sy = snapScalarForDraw(anchorY, pointerY, hTargets, threshold)
  const bbox = normalizeBBox(anchorX, anchorY, sx.value, sy.value)
  const vLines: number[] = sx.guide != null ? [sx.guide] : []
  const hLines: number[] = sy.guide != null ? [sy.guide] : []
  return { bbox, guides: { vLines, hLines } }
}

/** 将 bbox 裁剪到容器范围内。 */
export function clipBBoxToContainer(bbox: BBox, container: BBox): BBox | null {
  const [tx1, ty1, tx2, ty2] = container
  const cx1 = Math.max(bbox[0], tx1)
  const cy1 = Math.max(bbox[1], ty1)
  const cx2 = Math.min(bbox[2], tx2)
  const cy2 = Math.min(bbox[3], ty2)
  if (cx2 - cx1 < 4 || cy2 - cy1 < 4) return null
  return [cx1, cy1, cx2, cy2]
}

/** 拖拽绘制时把指针限制在 clipBounds 内，锚点固定（版面/表格共用）。 */
export function constrainDrawBBoxInContainer(
  anchorX: number,
  anchorY: number,
  pointerX: number,
  pointerY: number,
  container: BBox,
): BBox {
  const [tx1, ty1, tx2, ty2] = container
  const px = Math.max(tx1, Math.min(pointerX, tx2))
  const py = Math.max(ty1, Math.min(pointerY, ty2))
  const ax = Math.max(tx1, Math.min(anchorX, tx2))
  const ay = Math.max(ty1, Math.min(anchorY, ty2))
  const box = normalizeBBox(ax, ay, px, py)
  return clipBBoxToContainer(box, container) ?? box
}

export interface ComputeDrawBboxOptions {
  snapTargets: BBox[]
  pageW: number
  pageH: number
  threshold: number
  snapDisabled: boolean
  /** 表格容器等：限制绘制区域并作为吸附边界；版面检测不传。 */
  clipBounds?: BBox
}

/**
 * 统一的拖拽绘制 bbox 计算（版面检测 / 表格细粒度框共用）。
 * 锚点固定 → 可选吸附 → 可选裁剪到 clipBounds。
 */
export function computeDrawBbox(
  anchorX: number,
  anchorY: number,
  pointerX: number,
  pointerY: number,
  options: ComputeDrawBboxOptions,
): SnapResult {
  let px = pointerX
  let py = pointerY
  if (options.clipBounds) {
    const [tx1, ty1, tx2, ty2] = options.clipBounds
    px = Math.max(tx1, Math.min(px, tx2))
    py = Math.max(ty1, Math.min(py, ty2))
  }

  let bbox: BBox
  let guides: SnapGuides = { vLines: [], hLines: [] }

  if (!options.snapDisabled) {
    const snap = snapDrawBBox(
      anchorX,
      anchorY,
      px,
      py,
      options.snapTargets,
      options.pageW,
      options.pageH,
      options.threshold,
      options.clipBounds,
    )
    bbox = snap.bbox
    guides = snap.guides
  } else {
    bbox = normalizeBBox(anchorX, anchorY, px, py)
  }

  if (options.clipBounds) {
    const [x1, y1, x2, y2] = bbox
    const freeX = Math.abs(x2 - anchorX) >= Math.abs(x1 - anchorX) ? x2 : x1
    const freeY = Math.abs(y2 - anchorY) >= Math.abs(y1 - anchorY) ? y2 : y1
    bbox = constrainDrawBBoxInContainer(anchorX, anchorY, freeX, freeY, options.clipBounds)
  }

  return { bbox, guides }
}

/** 两个 bbox 是否相交（用于命中检测）。 */
export function bboxIntersect(a: BBox, b: BBox): boolean {
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3])
}

/**
 * 阅读顺序的几何启发式排序：从上到下、从左到右。
 * 双栏时按页宽中线把元素分到左右两栏，左栏整栏排完再排右栏。
 * 仅用作初始 auto-assign，用户随后可用拖拽调整。
 */
export function geometricReadingOrder(
  elements: Element[],
  pageW: number,
  doubleColumn = false,
): Element[] {
  const items = [...elements]
  if (!doubleColumn) {
    return items.sort((a, b) => {
      const dy = a.bbox[1] - b.bbox[1]
      if (Math.abs(dy) > 2) return dy
      return a.bbox[0] - b.bbox[0]
    })
  }
  const mid = pageW / 2
  const left = items.filter((e) => bboxCenter(e.bbox)[0] < mid)
  const right = items.filter((e) => bboxCenter(e.bbox)[0] >= mid)
  const sortCol = (arr: Element[]) =>
    arr.sort((a, b) => {
      const dy = a.bbox[1] - b.bbox[1]
      if (Math.abs(dy) > 2) return dy
      return a.bbox[0] - b.bbox[0]
    })
  return [...sortCol(left), ...sortCol(right)]
}

import type { BBox, Element } from '@/types/models'
import { bboxCenter } from './geometry'

/** 默认阅读路径线宽范围（PDF pt）；项目配置可覆盖。 */
export const READING_PATH_WIDTH = { min: 2, max: 9, haloExtra: 2.5 }
/** 与序号徽标一致的阅读路径主色 */
export const READING_PATH_COLOR = '#67c23a'
/** 与主路径协调的深色描边，增强在浅色底图上的对比（非白色光晕） */
export const READING_PATH_HALO = 'rgba(45, 90, 39, 0.85)'

export interface ReadingPathCenter {
  x: number
  y: number
  rank: number
}

export interface ReadingPath {
  centers: ReadingPathCenter[]
  /** 按阅读顺序连接各 bbox 中心的折线 [x1,y1,x2,y2,...] */
  points: number[]
}

export interface ProgressiveSegment {
  x1: number
  y1: number
  x2: number
  y2: number
  strokeWidth: number
}

export function polylineLength(points: number[]): number {
  let len = 0
  for (let i = 2; i < points.length; i += 2) {
    len += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1])
  }
  return len
}

/** 按 rank 取各元素 bbox 中心，连成一条阅读路径。 */
export function readingOrderPath(elements: Element[]): ReadingPath | null {
  const ranked = elements
    .filter((e) => e.rank != null)
    .sort((a, b) => a.rank! - b.rank!)

  if (ranked.length < 2) return null

  const centers: ReadingPathCenter[] = ranked.map((e) => {
    const [cx, cy] = bboxCenter(e.bbox)
    return { x: cx, y: cy, rank: e.rank! }
  })
  const points: number[] = []
  for (const c of centers) points.push(c.x, c.y)
  return { centers, points }
}

/**
 * 将路径拆为若干短段，每段线宽按路径进度从 min 均匀增至 max。
 * stepPx：采样步长（PDF pt），控制渐变平滑度。
 */
export function progressivePathSegments(
  points: number[],
  minW: number = READING_PATH_WIDTH.min,
  maxW: number = READING_PATH_WIDTH.max,
  stepPx = 10,
): ProgressiveSegment[] {
  if (points.length < 4) return []
  const total = polylineLength(points)
  if (total <= 0) return []

  const segments: ProgressiveSegment[] = []
  let walked = 0

  for (let i = 2; i < points.length; i += 2) {
    const x1 = points[i - 2]
    const y1 = points[i - 1]
    const x2 = points[i]
    const y2 = points[i + 1]
    const segLen = Math.hypot(x2 - x1, y2 - y1)
    if (segLen <= 0) continue

    const wStart = minW + (maxW - minW) * (walked / total)
    const wEnd = minW + (maxW - minW) * ((walked + segLen) / total)
    const steps = Math.max(2, Math.ceil(segLen / stepPx))
    let sx = x1
    let sy = y1

    for (let s = 1; s <= steps; s++) {
      const t = s / steps
      const ex = x1 + (x2 - x1) * t
      const ey = y1 + (y2 - y1) * t
      const w = wStart + (wEnd - wStart) * t
      segments.push({ x1: sx, y1: sy, x2: ex, y2: ey, strokeWidth: w })
      sx = ex
      sy = ey
    }
    walked += segLen
  }
  return segments
}

/** Canvas 绘制渐进加粗阅读路径（Konva sceneFunc 使用）。 */
export function drawProgressivePath(
  ctx: CanvasRenderingContext2D,
  points: number[],
  color: string,
  minW: number = READING_PATH_WIDTH.min,
  maxW: number = READING_PATH_WIDTH.max,
  haloExtra = 0,
): void {
  const total = polylineLength(points)
  if (total <= 0) return

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  let walked = 0

  for (let i = 2; i < points.length; i += 2) {
    const x1 = points[i - 2]
    const y1 = points[i - 1]
    const x2 = points[i]
    const y2 = points[i + 1]
    const segLen = Math.hypot(x2 - x1, y2 - y1)
    if (segLen <= 0) continue

    const wStart = minW + (maxW - minW) * (walked / total)
    const wEnd = minW + (maxW - minW) * ((walked + segLen) / total)
    const steps = Math.max(2, Math.ceil(segLen / 10))
    let sx = x1
    let sy = y1

    for (let s = 1; s <= steps; s++) {
      const t = s / steps
      const ex = x1 + (x2 - x1) * t
      const ey = y1 + (y2 - y1) * t
      const w = wStart + (wEnd - wStart) * t

      if (haloExtra > 0) {
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        ctx.lineTo(ex, ey)
        ctx.lineWidth = w + haloExtra
        ctx.strokeStyle = READING_PATH_HALO
        ctx.globalAlpha = 1
        ctx.stroke()
      }

      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(ex, ey)
      ctx.lineWidth = w
      ctx.strokeStyle = color
      ctx.globalAlpha = 0.95
      ctx.stroke()

      sx = ex
      sy = ey
    }
    walked += segLen
  }
  ctx.globalAlpha = 1
}

/** SVG viewBox 0–100 下的渐进路径线段（用于可视化页）。 */
export function progressivePathSvgSegments(
  points: number[],
  pageW: number,
  pageH: number,
  minW: number = READING_PATH_WIDTH.min,
  maxW: number = READING_PATH_WIDTH.max,
): Array<{ x1: number; y1: number; x2: number; y2: number; strokeWidth: number }> {
  const px = (x: number) => (x / pageW) * 100
  const py = (y: number) => (y / pageH) * 100
  const sw = (w: number) => (w / pageW) * 100
  return progressivePathSegments(points, minW, maxW).map((s) => ({
    x1: px(s.x1),
    y1: py(s.y1),
    x2: px(s.x2),
    y2: py(s.y2),
    strokeWidth: sw(s.strokeWidth),
  }))
}

// ---- 兼容旧 API（表格单元格等仍可能引用） ----

export interface ReadingSegment {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface ReadingConnector {
  fromRank: number
  toRank: number
  points: number[]
}

/** @deprecated 使用 readingOrderPath */
export function readingOrderConnectors(elements: Element[]): ReadingConnector[] {
  const path = readingOrderPath(elements)
  if (!path) return []
  const connectors: ReadingConnector[] = []
  for (let i = 0; i < path.centers.length - 1; i++) {
    connectors.push({
      fromRank: path.centers[i].rank,
      toRank: path.centers[i + 1].rank,
      points: [
        path.centers[i].x,
        path.centers[i].y,
        path.centers[i + 1].x,
        path.centers[i + 1].y,
      ],
    })
  }
  return connectors
}

/** 表格单元格在表格 bbox 内的相对坐标（0–1）。 */
export function cellRelativeBBox(tableBbox: BBox, cellBbox: BBox): BBox {
  const [tx1, ty1, tx2, ty2] = tableBbox
  const tw = tx2 - tx1
  const th = ty2 - ty1
  if (tw <= 0 || th <= 0) return [0, 0, 0, 0]
  return [
    (cellBbox[0] - tx1) / tw,
    (cellBbox[1] - ty1) / th,
    (cellBbox[2] - tx1) / tw,
    (cellBbox[3] - ty1) / th,
  ]
}

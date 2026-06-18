<script setup lang="ts">
import Konva from 'konva'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useAnnotationStore } from '@/stores/annotation'
import { useTaskStore } from '@/stores/task'
import { clampCanvasZoom, useUiStore } from '@/stores/ui'
import { useProjectConfigStore } from '@/stores/projectConfig'
import type { BBox, Element, TableCell } from '@/types/models'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getImageBlob } from '@/db/dexie'
import { normalizeBBox, clampBBox, snapGuidesForBBox, bboxCenter, computeDrawBbox, clipBBoxToContainer, type SnapGuides } from '@/utils/geometry'
import {
  readingOrderPath,
  drawProgressivePath,
} from '@/utils/readingConnectors'
import { createElement } from '@/utils/id'
import {
  getOcrDisplayItems,
  hitTableContainerAt,
  hitTableSubCellAt,
  isTableContainerType,
  isTableCellType,
  normalizeCellType,
  overlapsExistingTableCell,
  resolveDefaultCellType,
} from '@/utils/tableSubBoxes'
import { fitTextInBBox } from '@/utils/ocrTextLayout'

const annotation = useAnnotationStore()
const task = useTaskStore()
const ui = useUiStore()
const projectConfig = useProjectConfigStore()

const containerRef = ref<HTMLDivElement | null>(null)

let stage: Konva.Stage | null = null
let imageLayer: Konva.Layer
let boxLayer: Konva.Layer
let overlayLayer: Konva.Layer
let bgImage: Konva.Image | null = null
let transformer: Konva.Transformer
let drawPreview: Konva.Rect
const boxNodes = new Map<string, Konva.Rect>()
const badgeNodes = new Map<string, Konva.Group>()
const titleBadgeNodes = new Map<string, Konva.Group>()
const connectorNodes: Konva.Shape[] = []
const crossPageConnectorNodes: Konva.Arrow[] = []
const cellNodes = new Map<string, Konva.Rect>()
const ocrTextNodes = new Map<string, Konva.Text>()

// 交互状态
let isInteracting = false
/** 细粒度框按下未拖拽时，避免选中同步打断 Konva 拖拽/缩放。 */
let subCellPointerDown = false
let tableCellAdjustCommitting = false
let spaceDown = false
let spacePanning = false
const drawing = { active: false, panning: false, x1: 0, y1: 0, containerId: null as string | null }
let panLastScreen: { x: number; y: number } | null = null
type DragKind = 'rank' | 'crosspage' | 'title'
let dragMeta: { kind: DragKind; sourceId: string } | null = null
let dragHitFrame = 0 // 任务拖拽命中检测的 rAF 句柄（按帧限流）
let dragHintNode: Konva.Label | null = null
let dragHoverTargetId: string | null = null
let snapVGuide: Konva.Line
let snapHGuide: Konva.Line

// ---- 智能对齐吸附辅助线 ----
function snapThreshold(): number {
  // 固定 ~6 屏幕像素的吸附阈值，按缩放换算为 PDF point。
  return 6 / (stage?.scaleX() ?? 1)
}
function showSnapGuides(g: SnapGuides) {
  const pg = annotation.page
  if (!pg) return
  if (g.vLines.length) snapVGuide?.setAttrs({ points: [g.vLines[0], 0, g.vLines[0], pg.height], visible: true })
  else snapVGuide?.visible(false)
  if (g.hLines.length) snapHGuide?.setAttrs({ points: [0, g.hLines[0], pg.width, g.hLines[0]], visible: true })
  else snapHGuide?.visible(false)
  overlayLayer?.batchDraw()
}
function hideSnapGuides() {
  snapVGuide?.visible(false)
  snapHGuide?.visible(false)
  overlayLayer?.batchDraw()
}

/** 按当前任务设置画布默认光标（空白区域）。 */
function updateTaskCursor() {
  if (spaceDown || spacePanning || drawing.panning || drawing.active) return
  const t = task.active
  if (t === 'layout') {
    setCanvasCursor('crosshair')
    return
  }
  if (t === 'table') {
    setCanvasCursor('default')
    return
  }
  setCanvasCursor('default')
}

const CANVAS_CURSOR_CLASSES = [
  'cursor-default',
  'cursor-crosshair',
  'cursor-grab',
  'cursor-grabbing',
  'cursor-nwse-resize',
  'cursor-nesw-resize',
  'cursor-ns-resize',
  'cursor-ew-resize',
] as const

type CanvasCursor =
  | 'default'
  | 'crosshair'
  | 'grab'
  | 'grabbing'
  | 'nwse-resize'
  | 'nesw-resize'
  | 'ns-resize'
  | 'ew-resize'

function setCanvasCursor(cursor: CanvasCursor) {
  const el = containerRef.value
  if (!el) return
  for (const cls of CANVAS_CURSOR_CLASSES) el.classList.remove(cls)
  el.classList.add(`cursor-${cursor}`)
}

const TRANSFORMER_ANCHOR_CURSORS: Record<string, CanvasCursor> = {
  'top-left': 'nwse-resize',
  'bottom-right': 'nwse-resize',
  'top-right': 'nesw-resize',
  'bottom-left': 'nesw-resize',
  'top-center': 'ns-resize',
  'bottom-center': 'ns-resize',
  'middle-left': 'ew-resize',
  'middle-right': 'ew-resize',
}

function transformerAnchorKey(name: string | undefined): string | null {
  if (!name) return null
  const key = name.split(' ')[0]
  return TRANSFORMER_ANCHOR_CURSORS[key] ? key : null
}

function findTransformerAnchorName(target: Konva.Node): string | null {
  if (!transformer?.isVisible()) return null
  let node: Konva.Node | null = target
  while (node && node !== stage) {
    const key = transformerAnchorKey(node.name())
    if (key) {
      let parent: Konva.Node | null = node.parent
      while (parent) {
        if (parent === transformer) return key
        parent = parent.parent
      }
    }
    node = node.parent
  }
  return null
}

function isBoxKonvaNode(target: Konva.Node): boolean {
  let node: Konva.Node | null = target
  while (node && node !== boxLayer) {
    for (const box of boxNodes.values()) {
      if (node === box) return true
    }
    node = node.parent
  }
  return false
}

function isCellKonvaNode(target: Konva.Node): boolean {
  let node: Konva.Node | null = target
  while (node && node !== overlayLayer) {
    for (const cell of cellNodes.values()) {
      if (node === cell) return true
    }
    node = node.parent
  }
  return false
}

/** 根据指针下目标刷新光标（移动手形 / 锚点双向箭头 / 空白十字准星）。 */
function refreshCanvasCursor(e?: Konva.KonvaEventObject<MouseEvent | TouchEvent>) {
  if (!stage) return
  if (spacePanning || drawing.panning) {
    setCanvasCursor('grabbing')
    return
  }
  if (spaceDown) {
    setCanvasCursor('grab')
    return
  }
  if (drawing.active) {
    setCanvasCursor('crosshair')
    return
  }
  if (isInteracting) {
    const activeAnchor = transformer?.getActiveAnchor?.() ?? null
    if (activeAnchor && TRANSFORMER_ANCHOR_CURSORS[activeAnchor]) {
      setCanvasCursor(TRANSFORMER_ANCHOR_CURSORS[activeAnchor])
      return
    }
    setCanvasCursor('grabbing')
    return
  }

  const target =
    (e?.target as Konva.Node | undefined) ??
    (() => {
      const pos = stage.getPointerPosition()
      return pos ? (stage.getIntersection(pos) as Konva.Node | null) : null
    })()
  if (target) {
    const anchorName = findTransformerAnchorName(target)
    if (anchorName && TRANSFORMER_ANCHOR_CURSORS[anchorName]) {
      setCanvasCursor(TRANSFORMER_ANCHOR_CURSORS[anchorName])
      return
    }
    if (isBBoxAdjustTask() && isBoxKonvaNode(target)) {
      setCanvasCursor('grab')
      return
    }
    if (isSubCellAdjustTask() && isCellKonvaNode(target)) {
      setCanvasCursor('grab')
      return
    }
  }

  if (task.active === 'layout') {
    const pt = pdfPointer()
    if (pt && hitElementAtAny(pt.x, pt.y)) {
      setCanvasCursor('grab')
      return
    }
    setCanvasCursor('crosshair')
    return
  }

  if (task.active === 'table') {
    const pt = pdfPointer()
    if (pt) {
      const tc = tableCfg()
      if (hitTableSubCellAt(annotation.elements, tc, pt.x, pt.y, false)) {
        setCanvasCursor('grab')
        return
      }
      if (hitTableContainerAt(annotation.elements, tc, pt.x, pt.y)) {
        setCanvasCursor('crosshair')
        return
      }
    }
    setCanvasCursor('default')
    return
  }

  updateTaskCursor()
}

/** 绘制预览框描边：约 1 屏幕像素，便于对准边界。 */
function hairlineStrokeWidth(): number {
  if (!stage) return 0.75
  return Math.max(0.5, 1 / stage.scaleX())
}

/** 元素框描边：随缩放保持 ~1px，选中时略粗便于辨认。 */
function boxStrokeWidth(selected: boolean, _hovered: boolean): number {
  const hair = hairlineStrokeWidth()
  return selected ? Math.min(hair * 1.5, hair + 0.75) : hair
}

function subCellStrokeWidth(selected: boolean): number {
  const hair = hairlineStrokeWidth()
  return selected ? Math.min(hair * 1.5, hair + 0.75) : hair
}

function syncDrawPreviewStyle() {
  if (!drawPreview) return
  if (!drawing.active) {
    drawPreview.visible(false)
    return
  }
  drawPreview.strokeWidth(hairlineStrokeWidth())
  drawPreview.stroke('#409eff')
  drawPreview.fill('transparent')
  drawPreview.opacity(1)
}

function raiseDrawPreview() {
  drawPreview?.moveToTop()
  snapVGuide?.moveToTop()
  snapHGuide?.moveToTop()
  transformer?.moveToTop()
}

function resetDrawingState() {
  drawing.active = false
  drawing.panning = false
  drawing.containerId = null
  panLastScreen = null
  isInteracting = false
  subCellPointerDown = false
  drawPreview?.visible(false)
  hideSnapGuides()
  overlayLayer?.batchDraw()
}

/** 缩放后刷新描边/控点粗细（PDF 坐标下按屏幕像素换算）。 */
function syncHairlineStrokes() {
  syncDrawPreviewStyle()
  for (const [id, node] of boxNodes) {
    const selected = annotation.selectedIds.includes(id) && !annotation.selectedTableCellId
    const hovered = id === annotation.hoveredId
    node.strokeWidth(boxStrokeWidth(selected, hovered))
  }
  for (const [key, node] of cellNodes) {
    const [parentId, cellId] = key.split(':')
    const selected =
      annotation.selectedId === parentId && annotation.selectedTableCellId === cellId
    node.strokeWidth(subCellStrokeWidth(selected))
  }
  if (transformer) {
    const hair = hairlineStrokeWidth()
    transformer.borderStrokeWidth(hair)
    transformer.anchorStrokeWidth(hair)
    transformer.anchorSize(Math.max(4, 6 / (stage?.scaleX() ?? 1)))
  }
  const guideW = hairlineStrokeWidth()
  snapVGuide?.strokeWidth(guideW)
  snapHGuide?.strokeWidth(guideW)
  boxLayer?.batchDraw()
  overlayLayer?.batchDraw()
}

function bboxFromKonvaRect(node: Konva.Rect): BBox {
  const w = node.width() * node.scaleX()
  const h = node.height() * node.scaleY()
  return [node.x(), node.y(), node.x() + w, node.y() + h]
}

/** 移动/缩放时展示吸附建议线（不改动框体，Alt 可隐藏）。 */
function showAdjustSnapGuides(
  bbox: BBox,
  others: BBox[],
  snapBounds?: BBox,
  altKey = false,
) {
  const pg = annotation.page
  if (!pg || altKey) {
    hideSnapGuides()
    return
  }
  const guides = snapGuidesForBBox(
    bbox,
    others,
    pg.width,
    pg.height,
    snapThreshold(),
    snapBounds,
  )
  showSnapGuides(guides)
}

// ---- 坐标 ----
/** 指针在 PDF point 空间中的位置（画框 / 命中检测统一使用）。 */
function pdfPointer(): { x: number; y: number } | null {
  if (!stage) return null
  const rel = stage.getRelativePointerPosition()
  if (rel) return { x: rel.x, y: rel.y }
  const pos = stage.getPointerPosition()
  if (!pos) return null
  const scale = stage.scaleX()
  return {
    x: (pos.x - stage.x()) / scale,
    y: (pos.y - stage.y()) / scale,
  }
}

function pointerPos(): { x: number; y: number } | null {
  return pdfPointer()
}

function stagePointerPdf(): { x: number; y: number } | null {
  return pdfPointer()
}

/** 指针是否落在页面图像范围内（PDF point）。 */
function pointerInPage(x: number, y: number): boolean {
  const pg = annotation.page
  if (!pg) {
    console.warn('[画框] 页面未初始化')
    return false
  }
  const inRange = x >= 0 && x <= pg.width && y >= 0 && y <= pg.height
  if (!inRange) {
    console.log('[画框] 指针超出页面范围', { x, y, pageWidth: pg.width, pageHeight: pg.height })
  }
  return inRange
}

function screenPos(e: Konva.KonvaEventObject<MouseEvent | TouchEvent>): { x: number; y: number } {
  if (e.evt instanceof TouchEvent && e.evt.touches.length > 0) {
    return { x: e.evt.touches[0].clientX, y: e.evt.touches[0].clientY }
  }
  const me = e.evt as MouseEvent
  return { x: me.clientX, y: me.clientY }
}

function startCanvasPan(e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) {
  drawing.panning = true
  panLastScreen = screenPos(e)
  updatePanCursor()
}

function stopCanvasPan() {
  drawing.panning = false
  panLastScreen = null
  updatePanCursor()
}

function updatePanCursor() {
  if (spacePanning || drawing.panning) {
    setCanvasCursor('grabbing')
  } else if (spaceDown) {
    setCanvasCursor('grab')
  } else {
    refreshCanvasCursor()
  }
}

// ---- 图层：页面位图 ----
async function renderImage() {
  if (!stage || !annotation.page) {
    console.warn('[画框] renderImage: stage 或 page 未初始化', { stage: !!stage, page: !!annotation.page })
    return
  }
  const pg = annotation.page
  console.log('[画框] 渲染页面图像', { pageId: pg.id, width: pg.width, height: pg.height })
  imageLayer.destroyChildren()
  bgImage = null
  if (!pg.imageBlobKey) {
    console.warn('[画框] 页面没有图像数据')
    imageLayer.draw()
    return
  }
  const blob = await getImageBlob(pg.imageBlobKey)
  if (!blob) {
    console.error('[画框] 无法获取图像 Blob')
    return
  }
  const url = URL.createObjectURL(blob)
  const img = new Image()
  img.onload = () => {
    if (!stage) return
    console.log('[画框] 图像加载成功，创建 Konva.Image')
    bgImage = new Konva.Image({
      image: img,
      x: 0,
      y: 0,
      width: pg.width,
      height: pg.height,
      listening: false,
    })
    applyBgOpacity()
    imageLayer.add(bgImage)
    // 页面阴影底
    imageLayer.draw()
    URL.revokeObjectURL(url)
  }
  img.onerror = () => {
    console.error('[画框] 图像加载失败')
  }
  img.src = url
}

function applyBgOpacity() {
  if (!bgImage) return
  const reading = projectConfig.config.reading
  bgImage.opacity(task.active === 'reading' ? reading.bgOpacity : 1)
  imageLayer?.batchDraw()
}

function boxStroke(el: Element): string {
  return projectConfig.classMeta(el.type).stroke
}

function boxFill(el: Element): string {
  return projectConfig.classMeta(el.type).fill
}

/** 类别半透明填充，各任务（F1/F2 等）样式一致。 */
function boxFillFor(el: Element, _hovered: boolean): string {
  return boxFill(el)
}

/** 各任务统一使用版面类别配色；F5 文本识别可用 ocr.bboxOpacity 统一降低框体遮挡。 */
function boxOpacity(titleHidden: boolean): number {
  if (titleHidden) return 0
  if (task.active === 'ocr') return projectConfig.config.ocr.bboxOpacity
  return 1
}

function tableCfg() {
  return projectConfig.config.table
}

/** 命中细粒度子框 Konva 节点或 Transformer 控件。 */
function isTableCellOverlayTarget(target: Konva.Node): boolean {
  if (target === transformer) return true
  let node: Konva.Node | null = target
  while (node && node !== overlayLayer) {
    if (node === transformer) return true
    for (const cell of cellNodes.values()) {
      if (node === cell) return true
    }
    node = node.parent
  }
  return false
}

function refreshSubCellVisuals() {
  const tc = tableCfg()
  for (const [key, node] of cellNodes) {
    const sep = key.indexOf(':')
    const parentId = key.slice(0, sep)
    const cellId = key.slice(sep + 1)
    const parent = annotation.elements.find((e) => e.id === parentId)
    const cell = parent?.cells?.find((c) => c.id === cellId)
    if (!cell) continue
    const typeId = normalizeCellType(cell, resolveDefaultCellType(tc))
    const selected =
      annotation.selectedId === parentId && annotation.selectedTableCellId === cell.id
    node.stroke(subCellStroke(typeId, selected))
    node.strokeWidth(subCellStrokeWidth(selected))
  }
  overlayLayer.batchDraw()
  if (!isInteracting) {
    syncTransformer()
    if (task.active === 'ocr') raiseOcrTextLayer()
  }
}

function updateTableTransformerBounds() {
  if (task.active !== 'table') {
    transformer.boundBoxFunc(undefined)
    return
  }
  transformer.boundBoxFunc((_oldBox, newBox) => {
    const container = annotation.selectedId
      ? annotation.elements.find((e) => e.id === annotation.selectedId)
      : null
    const tc = tableCfg()
    if (!container || !tc.clipToContainer) return newBox
    const [tx1, ty1, tx2, ty2] = container.bbox
    const minSize = 4
    let { x, y, width: w, height: h } = newBox
    if (w < minSize) w = minSize
    if (h < minSize) h = minSize
    if (x < tx1) {
      w -= tx1 - x
      x = tx1
    }
    if (y < ty1) {
      h -= ty1 - y
      y = ty1
    }
    if (x + w > tx2) w = tx2 - x
    if (y + h > ty2) h = ty2 - y
    w = Math.max(minSize, w)
    h = Math.max(minSize, h)
    if (x + w > tx2) x = tx2 - w
    if (y + h > ty2) y = ty2 - h
    if (x < tx1) x = tx1
    if (y < ty1) y = ty1
    return { ...newBox, x, y, width: w, height: h }
  })
}

type BoxRenderMode = 'normal' | 'container-outline'

function elementsForBoxLayer(): { el: Element; mode: BoxRenderMode }[] {
  const els = annotation.elements
  const tc = tableCfg()
  // F4：仅显示可操作的容器类别
  if (task.active === 'table') {
    return els
      .filter((el) => isTableContainerType(tc, el.type))
      .map((el) => ({ el, mode: 'container-outline' as const }))
  }
  // F5：版式顶层 + 有细粒度子框时由 syncSubCells 展示子框
  if (task.active === 'ocr') {
    const topKeys = new Set(
      getOcrDisplayItems(els, tc)
        .filter((i) => !i.cellId)
        .map((i) => i.key),
    )
    return els.filter((el) => topKeys.has(el.id)).map((el) => ({ el, mode: 'normal' as const }))
  }
  // F1/F2/F3/F6：完整版面检测结果
  return els.map((el) => ({ el, mode: 'normal' as const }))
}

// ---- 图层：元素框 ----
function syncBoxes() {
  if (!stage) return
  const renderList = elementsForBoxLayer()
  const seen = new Set<string>()

  for (const { el, mode } of renderList) {
    seen.add(el.id)
    let node = boxNodes.get(el.id)
    const [x, y, x2, y2] = el.bbox
    const selected = annotation.selectedIds.includes(el.id) && !annotation.selectedTableCellId
    const hovered = el.id === annotation.hoveredId
    if (!node) {
      node = new Konva.Rect({
        x,
        y,
        width: Math.max(0, x2 - x),
        height: Math.max(0, y2 - y),
        draggable: false,
      })
      attachBoxEvents(node, el.id)
      boxLayer.add(node)
      boxNodes.set(el.id, node)
    } else if (!isInteracting) {
      node.setAttrs({
        x,
        y,
        width: Math.max(0, x2 - x),
        height: Math.max(0, y2 - y),
        scaleX: 1,
        scaleY: 1,
      })
    }
    const titleHidden = task.active === 'title' && task.titleOnlyMode && el.titleLevel == null
    const containerSelected = task.active === 'table' && selected && mode === 'container-outline'
    node.setAttrs({
      stroke: boxStroke(el),
      strokeWidth: boxStrokeWidth(selected, hovered) * (containerSelected ? 1.35 : 1),
      fill: mode === 'container-outline' ? 'transparent' : boxFillFor(el, hovered),
      opacity: boxOpacity(titleHidden),
      dash: mode === 'container-outline' ? (containerSelected ? undefined : [6, 4]) : undefined,
      draggable: !titleHidden && (isBBoxAdjustTask() || isBboxTaskDrag()),
      visible: !titleHidden,
      listening: task.active === 'table' ? false : !titleHidden,
    })
  }

  // 删除已不存在的节点
  for (const [id, node] of boxNodes) {
    if (!seen.has(id)) {
      node.destroy()
      boxNodes.delete(id)
    }
  }

  if (!isInteracting) {
    syncTransformer()
    syncAllOverlays()
  }
  syncHairlineStrokes()
  boxLayer.draw()
}

function syncAllOverlays() {
  syncRankBadges()
  syncTitleBadges()
  syncCrossPageLayer()
  syncSubCells()
  syncOcrLabels()
}

/** 将 OCR 文本节点置于细粒度框之上、Transformer 之下。 */
function raiseOcrTextLayer() {
  for (const node of ocrTextNodes.values()) {
    node.moveToTop()
  }
  if (transformer?.nodes().length) {
    transformer.moveToTop()
  }
}

function syncTransformer() {
  if (isInteracting) return
  if (task.active === 'layout') {
    transformer.boundBoxFunc(undefined)
    transformer.enabledAnchors([
      'top-left',
      'top-center',
      'top-right',
      'middle-left',
      'middle-right',
      'bottom-left',
      'bottom-center',
      'bottom-right',
    ])
    const nodes = annotation.selectedIds
      .map((sid) => boxNodes.get(sid))
      .filter((n): n is Konva.Rect => !!n)
    if (nodes.length) {
      transformer.nodes(nodes)
      transformer.show()
      transformer.moveToTop()
    } else {
      transformer.nodes([])
      transformer.hide()
    }
  } else if (
    task.active === 'table' &&
    annotation.selectedTableCellId &&
    annotation.selectedId
  ) {
    updateTableTransformerBounds()
    transformer.enabledAnchors(['top-left', 'top-right', 'bottom-left', 'bottom-right'])
    const key = `${annotation.selectedId}:${annotation.selectedTableCellId}`
    const node = cellNodes.get(key)
    if (node) {
      node.moveToTop()
      transformer.nodes([node])
      transformer.show()
      transformer.moveToTop()
    } else {
      transformer.nodes([])
      transformer.hide()
    }
  } else {
    transformer.boundBoxFunc(undefined)
    transformer.nodes([])
    transformer.hide()
  }
  overlayLayer.draw()
}

function isReadingRankTask(): boolean {
  return task.active === 'reading'
}

/** 仅阅读顺序任务展示路径连线。 */
function isReadingPathTask(): boolean {
  return task.active === 'reading'
}

function isBboxTaskDrag(): boolean {
  return (
    task.active === 'reading' || task.active === 'crosspage' || task.active === 'title'
  )
}

/** 版面检测：支持拖拽移动与 Transformer 缩放。 */
function isBBoxAdjustTask(): boolean {
  return task.active === 'layout'
}

/** 表格细粒度框：支持拖拽与缩放。 */
function isSubCellAdjustTask(): boolean {
  return task.active === 'table'
}

function taskDragKind(): DragKind {
  if (task.active === 'crosspage') return 'crosspage'
  if (task.active === 'title') return 'title'
  return 'rank'
}

function dragHintLabel(el: Element, kind: DragKind): string {
  if (kind === 'rank') return el.rank != null ? `序号 ${el.rank}` : '插入顺序'
  if (kind === 'title') {
    if (el.titleLevel == null) return '未设层级'
    return projectConfig.titleMeta(el.titleLevel).label
  }
  return '跨页续接'
}

function dragHintWithTarget(source: Element, target: Element | null, kind: DragKind): string {
  const base = dragHintLabel(source, kind)
  if (!target || target.id === source.id) return base
  if (kind === 'rank') {
    const t = target.rank != null ? `序号 ${target.rank}` : '未排序'
    return `${base} → ${t}`
  }
  if (kind === 'title') {
    const lv =
      target.titleLevel != null
        ? projectConfig.titleMeta(target.titleLevel).label
        : '设层级'
    return `${base} → ${lv}`
  }
  return `${base} → 链接`
}

function showDragHint(text: string, x: number, y: number) {
  hideDragHint()
  dragHintNode = new Konva.Label({ x: x + 14, y: y + 14, listening: false })
  dragHintNode.add(
    new Konva.Tag({
      fill: 'rgba(48, 49, 51, 0.92)',
      cornerRadius: 6,
      pointerDirection: 'left',
      pointerWidth: 8,
      pointerHeight: 12,
      lineJoin: 'round',
      shadowColor: 'black',
      shadowBlur: 4,
      shadowOpacity: 0.3,
    }),
  )
  dragHintNode.add(
    new Konva.Text({
      text,
      fontSize: 12,
      fontStyle: 'bold',
      fill: '#fff',
      padding: 8,
    }),
  )
  overlayLayer.add(dragHintNode)
  dragHintNode.moveToTop()
  overlayLayer.draw()
}

function updateDragHint(text: string, x: number, y: number) {
  if (!dragHintNode) {
    showDragHint(text, x, y)
    return
  }
  dragHintNode.position({ x: x + 14, y: y + 14 })
  const textNode = dragHintNode.findOne('Text') as Konva.Text | undefined
  if (textNode) textNode.text(text)
  overlayLayer.draw()
}

function clearDragHoverTarget() {
  if (!dragHoverTargetId) return
  dragHoverTargetId = null
  for (const [id, node] of boxNodes) {
    const el = annotation.elements.find((e) => e.id === id)
    if (!el) continue
    node.stroke(boxStroke(el))
    node.strokeWidth(boxStrokeWidth(id === annotation.selectedId, id === annotation.hoveredId))
  }
  boxLayer.draw()
}

function setDragHoverTarget(targetId: string | null) {
  if (dragHoverTargetId === targetId) return
  dragHoverTargetId = targetId
  for (const [id, node] of boxNodes) {
    const el = annotation.elements.find((e) => e.id === id)
    if (!el) continue
    const isTarget = id === targetId
    node.stroke(isTarget ? '#f56c6c' : boxStroke(el))
    node.strokeWidth(isTarget ? subCellStrokeWidth(true) : boxStrokeWidth(id === annotation.selectedId, id === annotation.hoveredId))
  }
  boxLayer.draw()
}

function hideDragHint() {
  dragHintNode?.destroy()
  dragHintNode = null
  clearDragHoverTarget()
}

function promptEditRank(id: string) {
  const el = annotation.elements.find((x) => x.id === id)
  if (!el) return
  ElMessageBox.prompt('编辑阅读顺序序号', '阅读顺序', {
    inputValue: el.rank != null ? String(el.rank) : '',
    inputPattern: /^[1-9]\d*$/,
    inputErrorMessage: '请输入正整数',
    confirmButtonText: '确定',
    cancelButtonText: '取消',
  })
    .then(({ value }) => {
      const n = parseInt(value, 10)
      if (!isNaN(n) && n > 0) annotation.setRankAt(id, n)
    })
    .catch(() => {})
}

function onTaskDragEnd(sourceId: string, kind: DragKind) {
  const pt = stagePointerPdf()
  if (!pt) return
  const target = hitElementAtAny(pt.x, pt.y)
  if (!target || target.id === sourceId) return
  if (kind === 'rank') {
    annotation.insertIntoReadingOrder(sourceId, target.id)
  } else if (kind === 'title') {
    const source = annotation.elements.find((e) => e.id === sourceId)
    if (source?.titleLevel != null) {
      annotation.setTitleLevel(target.id, source.titleLevel)
    }
  } else {
    annotation.setCrossPageLink(sourceId, target.id)
  }
}

function attachBoxEvents(node: Konva.Rect, id: string) {
  node.on('mouseenter', () => {
    annotation.hover(id)
  })
  node.on('mouseleave', () => {
    annotation.hover(null)
  })
  node.on('click tap', (e) => {
    e.cancelBubble = true
    const additive = !!(e.evt as MouseEvent).ctrlKey || !!(e.evt as MouseEvent).metaKey
    if (task.active === 'table') {
      annotation.select(id)
      annotation.selectTableCell(null)
      syncSubCells()
      syncBoxes()
      return
    }
    if (task.active === 'ocr') {
      annotation.select(id, additive)
      annotation.selectTableCell(null)
      syncBoxes()
      refreshSubCellVisuals()
      return
    }
    annotation.select(id, additive)
    syncTransformer()
    syncBoxes()
  })
  node.on('dblclick dbltap', (e) => {
    e.cancelBubble = true
    if (task.active === 'reading') {
      promptEditRank(id)
      return
    }
    if (task.active !== 'ocr') return
    promptEditOcrText(null, null, id)
  })
  // 移动/缩放提交（layout）；任务拖拽（reading/ocr/crosspage）
  let oldBBox: BBox | null = null
  let taskDragOrigin: BBox | null = null
  node.on('dragstart', () => {
    const el = annotation.elements.find((e) => e.id === id)
    if (!el) return
    if (isBboxTaskDrag()) {
      isInteracting = true
      taskDragOrigin = [...el.bbox] as BBox
      const kind = taskDragKind()
      dragMeta = { kind, sourceId: id }
      const pt = stagePointerPdf()
      if (pt) showDragHint(dragHintLabel(el, kind), pt.x, pt.y)
      node.moveToTop()
      return
    }
    if (!isBBoxAdjustTask()) return
    isInteracting = true
    oldBBox = [...el.bbox] as BBox
    transformer.nodes([])
    transformer.hide()
    setCanvasCursor('grabbing')
  })
  node.on('dragmove', (e) => {
    if (isBboxTaskDrag() && taskDragOrigin) {
      const [x1, y1, x2, y2] = taskDragOrigin
      node.setAttrs({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 })
      // 命中检测 + 提示按帧限流（hitElementAtAny 为 O(n)，避免每个 mousemove 都跑）。
      const src = annotation.elements.find((e) => e.id === id)
      const meta = dragMeta
      if (src && meta && !dragHitFrame) {
        const sourceId = id
        const kind = meta.kind
        dragHitFrame = requestAnimationFrame(() => {
          dragHitFrame = 0
          const p = stagePointerPdf()
          if (!p) return
          const target = hitElementAtAny(p.x, p.y)
          updateDragHint(dragHintWithTarget(src, target, kind), p.x, p.y)
          setDragHoverTarget(target && target.id !== sourceId ? target.id : null)
        })
      }
      return
    }
    if (!isBBoxAdjustTask()) return
    showAdjustSnapGuides(
      bboxFromKonvaRect(node),
      annotation.elements.filter((el) => el.id !== id).map((el) => el.bbox),
      undefined,
      (e.evt as MouseEvent).altKey,
    )
  })
  node.on('dragend', () => {
    if (isBboxTaskDrag()) {
      if (dragHitFrame) {
        cancelAnimationFrame(dragHitFrame)
        dragHitFrame = 0
      }
      isInteracting = false
      const meta = dragMeta
      dragMeta = null
      taskDragOrigin = null
      hideDragHint()
      if (meta) onTaskDragEnd(meta.sourceId, meta.kind)
      syncAllOverlays()
      syncBoxes()
      return
    }
    const el = annotation.elements.find((e) => e.id === id)
    if (el && oldBBox) {
      const nb = [node.x(), node.y(), node.x() + node.width(), node.y() + node.height()] as BBox
      annotation.commitMoveBbox(id, oldBBox, nb)
    }
    isInteracting = false
    hideSnapGuides()
    syncBoxes()
    refreshCanvasCursor()
  })
  node.on('transformstart', () => {
    if (!isBBoxAdjustTask()) return
    isInteracting = true
    const el = annotation.elements.find((e) => e.id === id)
    if (el) oldBBox = [...el.bbox] as BBox
    const activeAnchor = transformer.getActiveAnchor()
    if (activeAnchor && TRANSFORMER_ANCHOR_CURSORS[activeAnchor]) {
      setCanvasCursor(TRANSFORMER_ANCHOR_CURSORS[activeAnchor])
    }
  })
  node.on('transform', (e) => {
    if (!isBBoxAdjustTask()) return
    showAdjustSnapGuides(
      bboxFromKonvaRect(node),
      annotation.elements.filter((el) => el.id !== id).map((el) => el.bbox),
      undefined,
      (e.evt as MouseEvent).altKey,
    )
  })
  node.on('transformend', () => {
    if (!isBBoxAdjustTask()) return
    const el = annotation.elements.find((e) => e.id === id)
    if (el && oldBBox) {
      const nb = bboxFromKonvaRect(node)
      node.scaleX(1)
      node.scaleY(1)
      node.width(nb[2] - nb[0])
      node.height(nb[3] - nb[1])
      node.position({ x: nb[0], y: nb[1] })
      annotation.commitMoveBbox(id, oldBBox, nb)
    }
    isInteracting = false
    hideSnapGuides()
    syncBoxes()
    syncTransformer()
    refreshCanvasCursor()
  })
}

// ---- 图层：阅读顺序 / OCR 文本流（序号 + 渐进路径） ----

function syncRankConnectors() {
  for (const n of connectorNodes) n.destroy()
  connectorNodes.length = 0
  if (!isReadingPathTask()) return

  const path = readingOrderPath(annotation.elements)
  if (!path) return

  const { pathColor, pathMinWidth, pathMaxWidth } = projectConfig.config.reading
  const line = new Konva.Shape({
    listening: false,
    sceneFunc: (context) => {
      const ctx = context._context as CanvasRenderingContext2D
      drawProgressivePath(ctx, path.points, pathColor, pathMinWidth, pathMaxWidth, 0)
    },
  })
  overlayLayer.add(line)
  line.moveToBottom()
  connectorNodes.push(line)
}

const RANK_BADGE_R = 9
const RANK_BADGE_PAD = 2

function makeRankBadge(el: Element, label: string, fill: string, isPlus: boolean) {
  const [x1, y1] = el.bbox
  const cx = x1 + RANK_BADGE_PAD + RANK_BADGE_R
  const cy = y1 + RANK_BADGE_PAD + RANK_BADGE_R
  const g = new Konva.Group({ x: cx, y: cy, draggable: false, listening: false })
  const circle = new Konva.Circle({
    radius: RANK_BADGE_R,
    fill,
    stroke: '#fff',
    strokeWidth: 1.5,
    dash: isPlus ? [3, 2] : undefined,
  })
  const text = new Konva.Text({
    text: label,
    fontSize: isPlus ? 12 : 10,
    fontStyle: 'bold',
    fill: '#fff',
    width: RANK_BADGE_R * 2,
    align: 'center',
    x: -RANK_BADGE_R,
    y: isPlus ? -7 : -5,
    listening: false,
  })
  g.add(circle)
  g.add(text)
  return g
}

function syncRankBadges() {
  for (const n of badgeNodes.values()) n.destroy()
  badgeNodes.clear()
  syncRankConnectors()
  if (!isReadingRankTask()) {
    overlayLayer.draw()
    return
  }
  for (const el of annotation.elements) {
    if (el.rank != null) {
      const g = makeRankBadge(el, String(el.rank), projectConfig.config.reading.rankBadgeColor, false)
      overlayLayer.add(g)
      g.moveToTop()
      badgeNodes.set(el.id, g)
    } else {
      const g = makeRankBadge(el, '+', projectConfig.config.reading.unrankedBadgeColor, true)
      overlayLayer.add(g)
      g.moveToTop()
      badgeNodes.set(el.id, g)
    }
  }
  transformer.moveToTop()
  overlayLayer.draw()
}

// ---- 图层：标题层级（框边标签） ----

const TITLE_BADGE_H = 18
const TITLE_BADGE_PAD = 2
const TITLE_BADGE_MIN_W = 24

function makeTitleBadge(el: Element) {
  const meta = el.titleLevel != null ? projectConfig.titleMeta(el.titleLevel) : undefined
  const label = meta?.label ?? '—'
  const fill = meta?.stroke ?? '#909399'
  const [x1, y1] = el.bbox

  const g = new Konva.Group({
    x: x1 + TITLE_BADGE_PAD,
    y: y1 - TITLE_BADGE_H - TITLE_BADGE_PAD,
    listening: false,
  })
  const text = new Konva.Text({
    text: label,
    fontSize: 10,
    fontStyle: 'bold',
    fill: '#fff',
    width: TITLE_BADGE_MIN_W,
    align: 'center',
    y: 4,
    listening: false,
  })
  const w = Math.max(TITLE_BADGE_MIN_W, text.width() + 8)
  text.width(w)
  const rect = new Konva.Rect({
    width: w,
    height: TITLE_BADGE_H,
    fill,
    cornerRadius: 4,
    stroke: '#fff',
    strokeWidth: 1,
    x: 0,
    y: 0,
  })
  text.x(0)
  g.add(rect)
  g.add(text)
  return g
}

function syncTitleBadges() {
  for (const n of titleBadgeNodes.values()) n.destroy()
  titleBadgeNodes.clear()
  if (task.active !== 'title') return

  for (const el of annotation.elements) {
    if (task.titleOnlyMode && el.titleLevel == null) continue
    const g = makeTitleBadge(el)
    overlayLayer.add(g)
    g.moveToTop()
    titleBadgeNodes.set(el.id, g)
  }
  transformer.moveToTop()
  overlayLayer.draw()
}

// ---- 图层：跨页续接（连线） ----
function syncCrossPageConnectors() {
  for (const n of crossPageConnectorNodes) n.destroy()
  crossPageConnectorNodes.length = 0
  if (task.active !== 'crosspage') return
  for (const el of annotation.elements) {
    const toId = el.crossPage?.linkedTo
    if (!toId) continue
    const target = annotation.elements.find((e) => e.id === toId)
    if (!target) continue
    const [x1, y1] = [(el.bbox[0] + el.bbox[2]) / 2, el.bbox[3]]
    const [x2, y2] = [(target.bbox[0] + target.bbox[2]) / 2, target.bbox[1]]
    const cp = projectConfig.config.crosspage
    const arrow = new Konva.Arrow({
      points: [x1, y1, x2, y2],
      stroke: cp.connectorColor,
      fill: cp.connectorColor,
      strokeWidth: cp.connectorWidth,
      pointerLength: 10,
      pointerWidth: 10,
      dash: [6, 4],
      listening: false,
      opacity: 0.85,
    })
    overlayLayer.add(arrow)
    arrow.moveToBottom()
    crossPageConnectorNodes.push(arrow)
  }
}

function syncCrossPageLayer() {
  syncCrossPageConnectors()
  overlayLayer.draw()
}

/** 命中任意元素框（PDF point）。 */
function hitElementAtAny(x: number, y: number): Element | null {
  let best: Element | null = null
  let bestArea = Infinity
  for (const el of annotation.elements) {
    const [x1, y1, x2, y2] = el.bbox
    if (x >= x1 && x <= x2 && y >= y1 && y <= y2) {
      const a = (x2 - x1) * (y2 - y1)
      if (a < bestArea) {
        bestArea = a
        best = el
      }
    }
  }
  return best
}

// ---- 图层：表格单元格 ----
// ---- 图层：容器内细粒度子框（F4 / F5） ----
function subCellStroke(typeId: string, selected: boolean): string {
  return selected ? '#f56c6c' : projectConfig.tableCellMeta(typeId).stroke
}

function promptEditOcrText(containerId: string | null, cellId: string | null, elementId: string) {
  const container = containerId ? annotation.elements.find((e) => e.id === containerId) : null
  const cell = cellId ? container?.cells?.find((c) => c.id === cellId) : null
  const el = annotation.elements.find((e) => e.id === elementId)
  const current = cell?.text ?? el?.text ?? ''
  ElMessageBox.prompt('编辑 OCR 文本', '文本识别', {
    inputType: 'textarea',
    inputValue: current,
    confirmButtonText: '确定',
    cancelButtonText: '取消',
  })
    .then(({ value }) => {
      if (value == null) return
      if (cell && containerId && cellId) {
        annotation.setTableCellText(containerId, cellId, value)
      } else {
        annotation.setText(elementId, value)
      }
    })
    .catch(() => {})
}

function applyClampedTableCellBBox(raw: BBox, parentId: string): BBox {
  const parent = annotation.elements.find((e) => e.id === parentId)
  if (!parent) return raw
  let b = raw
  if (tableCfg().clipToContainer) {
    const clipped = clipBBoxToContainer(b, parent.bbox)
    if (clipped) b = clipped
  }
  const pg = annotation.page
  if (pg) b = clampBBox(b, pg.width, pg.height)
  return b
}

function normalizeSubCellNodeFromBBox(node: Konva.Rect, b: BBox) {
  node.scaleX(1)
  node.scaleY(1)
  node.width(Math.max(0, b[2] - b[0]))
  node.height(Math.max(0, b[3] - b[1]))
  node.position({ x: b[0], y: b[1] })
}

function finishTableCellAdjust(
  node: Konva.Rect,
  parentId: string,
  cellId: string,
  oldBBox: BBox,
) {
  if (tableCellAdjustCommitting) return
  tableCellAdjustCommitting = true
  try {
    hideSnapGuides()
    const nb = applyClampedTableCellBBox(bboxFromKonvaRect(node), parentId)
    normalizeSubCellNodeFromBBox(node, nb)
    node.draggable(true)
    annotation.commitMoveTableCellBBox(parentId, cellId, oldBBox, nb)
  } finally {
    tableCellAdjustCommitting = false
    subCellPointerDown = false
    isInteracting = false
    requestAnimationFrame(() => {
      refreshSubCellVisuals()
      refreshCanvasCursor()
      if (task.active === 'ocr') syncOcrLabels()
    })
  }
}

function attachSubCellTableEvents(node: Konva.Rect, parentId: string, cellId: string) {
  let oldBBox: BBox | null = null

  const getParent = () => annotation.elements.find((e) => e.id === parentId)
  const getCell = () => getParent()?.cells?.find((c) => c.id === cellId)

  const siblingBboxes = (): BBox[] => {
    const parent = getParent()
    return (parent?.cells ?? []).filter((c) => c.id !== cellId).map((c) => c.bbox)
  }

  const cellSnapBounds = (): BBox | undefined => {
    const parent = getParent()
    if (!parent || !tableCfg().clipToContainer) return undefined
    return parent.bbox
  }

  node.dragBoundFunc((pos) => {
    const parent = getParent()
    if (!parent || !tableCfg().clipToContainer) return pos
    const w = node.width() * node.scaleX()
    const h = node.height() * node.scaleY()
    const [tx1, ty1, tx2, ty2] = parent.bbox
    return {
      x: Math.min(Math.max(pos.x, tx1), Math.max(tx1, tx2 - w)),
      y: Math.min(Math.max(pos.y, ty1), Math.max(ty1, ty2 - h)),
    }
  })

  node.on('mousedown touchstart', (e) => {
    if (task.active !== 'table') return
    e.cancelBubble = true
    subCellPointerDown = true
    isInteracting = true
    if (annotation.selectedId !== parentId || annotation.selectedTableCellId !== cellId) {
      annotation.selectTableSubCell(parentId, cellId)
    }
  })
  node.on('mouseup touchend', () => {
    if (!isSubCellAdjustTask() || !subCellPointerDown) return
    if (node.isDragging()) return
    subCellPointerDown = false
    isInteracting = false
    refreshSubCellVisuals()
    refreshCanvasCursor()
  })

  node.on('dragstart', () => {
    if (!isSubCellAdjustTask()) return
    const cell = getCell()
    if (!cell) return
    subCellPointerDown = false
    isInteracting = true
    oldBBox = [...cell.bbox] as BBox
    transformer.nodes([])
    transformer.hide()
    setCanvasCursor('grabbing')
  })
  node.on('dragmove', (e) => {
    if (!isSubCellAdjustTask()) return
    showAdjustSnapGuides(
      bboxFromKonvaRect(node),
      siblingBboxes(),
      cellSnapBounds(),
      (e.evt as MouseEvent).altKey,
    )
  })
  node.on('dragend', () => {
    if (!isSubCellAdjustTask()) return
    const cell = getCell()
    if (!cell || !oldBBox) {
      isInteracting = false
      subCellPointerDown = false
      refreshSubCellVisuals()
      refreshCanvasCursor()
      return
    }
    finishTableCellAdjust(node, parentId, cellId, oldBBox)
    oldBBox = null
  })
  node.on('transformstart', () => {
    if (!isSubCellAdjustTask()) return
    const cell = getCell()
    if (!cell) return
    subCellPointerDown = false
    isInteracting = true
    oldBBox = [...cell.bbox] as BBox
    node.draggable(false)
    const activeAnchor = transformer.getActiveAnchor()
    if (activeAnchor && TRANSFORMER_ANCHOR_CURSORS[activeAnchor]) {
      setCanvasCursor(TRANSFORMER_ANCHOR_CURSORS[activeAnchor])
    }
  })
  node.on('transform', (e) => {
    if (!isSubCellAdjustTask()) return
    showAdjustSnapGuides(
      bboxFromKonvaRect(node),
      siblingBboxes(),
      cellSnapBounds(),
      (e.evt as MouseEvent).altKey,
    )
  })
  node.on('transformend', () => {
    if (!isSubCellAdjustTask()) return
    const saved = oldBBox
    oldBBox = null
    if (!saved) {
      isInteracting = false
      node.draggable(true)
      refreshSubCellVisuals()
      refreshCanvasCursor()
      return
    }
    finishTableCellAdjust(node, parentId, cellId, saved)
  })

  node.draggable(true)
}

function applySubCellNodeAttrs(
  node: Konva.Rect,
  parentId: string,
  cell: TableCell,
  ocrMode: boolean,
  syncGeometry: boolean,
) {
  const tc = tableCfg()
  const typeId = normalizeCellType(cell, resolveDefaultCellType(tc))
  const [x, y, x2, y2] = cell.bbox
  const selected =
    annotation.selectedId === parentId && annotation.selectedTableCellId === cell.id
  const meta = projectConfig.tableCellMeta(typeId)
  const attrs: Konva.RectConfig = {
    stroke: subCellStroke(typeId, selected),
    strokeWidth: subCellStrokeWidth(selected),
    fill: meta.fill,
    opacity: ocrMode ? boxOpacity(false) : 1,
  }
  if (syncGeometry) {
    attrs.x = x
    attrs.y = y
    attrs.width = Math.max(0, x2 - x)
    attrs.height = Math.max(0, y2 - y)
    attrs.scaleX = 1
    attrs.scaleY = 1
  }
  node.setAttrs(attrs)
}

function createSubCellNode(
  nodeKey: string,
  parentId: string,
  cell: TableCell,
  ocrMode: boolean,
) {
  const tc = tableCfg()
  const typeId = normalizeCellType(cell, resolveDefaultCellType(tc))
  if (!isTableCellType(tc, typeId)) return
  const rect = new Konva.Rect({ listening: true, draggable: true })
  applySubCellNodeAttrs(rect, parentId, cell, ocrMode, true)
  rect.on('click tap', (e) => {
    e.cancelBubble = true
    annotation.selectTableSubCell(parentId, cell.id)
    refreshSubCellVisuals()
  })
  rect.on('dblclick dbltap', (e) => {
    e.cancelBubble = true
    if (task.active === 'ocr') {
      promptEditOcrText(parentId, cell.id, parentId)
    }
  })
  if (!ocrMode) {
    attachSubCellTableEvents(rect, parentId, cell.id)
  }
  overlayLayer.add(rect)
  cellNodes.set(nodeKey, rect)
}

function upsertSubCellNode(
  nodeKey: string,
  parentId: string,
  cell: TableCell,
  ocrMode: boolean,
) {
  const tc = tableCfg()
  const typeId = normalizeCellType(cell, resolveDefaultCellType(tc))
  if (!isTableCellType(tc, typeId)) return
  const existing = cellNodes.get(nodeKey)
  if (!existing) {
    createSubCellNode(nodeKey, parentId, cell, ocrMode)
    return
  }
  applySubCellNodeAttrs(existing, parentId, cell, ocrMode, !isInteracting)
}

function syncSubCells() {
  const tc = tableCfg()
  if (task.active !== 'table' && task.active !== 'ocr') {
    for (const n of cellNodes.values()) n.destroy()
    cellNodes.clear()
    overlayLayer.draw()
    return
  }
  if (isInteracting || drawing.active) return

  const seen = new Set<string>()
  if (task.active === 'table') {
    for (const el of annotation.elements) {
      if (!isTableContainerType(tc, el.type)) continue
      for (const cell of el.cells ?? []) {
        const key = `${el.id}:${cell.id}`
        seen.add(key)
        upsertSubCellNode(key, el.id, cell, false)
      }
    }
    for (const [key, node] of cellNodes) {
      if (!seen.has(key)) {
        node.destroy()
        cellNodes.delete(key)
      }
    }
    overlayLayer.draw()
    syncTransformer()
    return
  }
  for (const item of getOcrDisplayItems(annotation.elements, tc)) {
    if (!item.parentId || !item.cellId) continue
    const parent = annotation.elements.find((e) => e.id === item.parentId)
    const cell = parent?.cells?.find((c) => c.id === item.cellId)
    if (!cell) continue
    seen.add(item.key)
    upsertSubCellNode(item.key, item.parentId, cell, true)
  }
  for (const [key, node] of cellNodes) {
    if (!seen.has(key)) {
      node.destroy()
      cellNodes.delete(key)
    }
  }
  overlayLayer.draw()
  syncOcrLabels()
}

// ---- 图层：OCR 文本预览 ----
function syncOcrLabels() {
  for (const n of ocrTextNodes.values()) n.destroy()
  ocrTextNodes.clear()
  if (task.active !== 'ocr') return
  if (!projectConfig.config.ocr.showTextOverlay) {
    overlayLayer.draw()
    return
  }
  const tc = tableCfg()
  const ocrCfg = projectConfig.config.ocr
  for (const item of getOcrDisplayItems(annotation.elements, tc)) {
    if (!item.text?.trim()) continue
    const [x, y, x2, y2] = item.bbox
    const innerW = Math.max(0, x2 - x - 4)
    const innerH = Math.max(0, y2 - y - 4)
    if (innerW < 2 || innerH < 2) continue
    const fontSize = fitTextInBBox(item.text, innerW, innerH, {
      maxFontSize: 14,
      minFontSize: 4,
      fontFamily: ocrCfg.textFontFamily,
    })
    const t = new Konva.Text({
      x: x + 2,
      y: y + 2,
      width: innerW,
      height: innerH,
      text: item.text,
      fontSize,
      fontFamily: ocrCfg.textFontFamily,
      lineHeight: 1.12,
      fill: ocrCfg.textColor,
      listening: false,
      wrap: 'word',
      verticalAlign: 'top',
    })
    overlayLayer.add(t)
    ocrTextNodes.set(item.key, t)
  }
  raiseOcrTextLayer()
  overlayLayer.draw()
}

// ---- 画布交互：画框 / 平移 / 缩放（版面检测与表格细粒度框共用 computeDrawBbox） ----

/** 开始一次拖拽画框（PDF 坐标）。 */
function beginDrawAt(pt: { x: number; y: number }, containerId: string | null = null) {
  drawing.containerId = containerId
  drawing.active = true
  drawing.x1 = pt.x
  drawing.y1 = pt.y
  drawPreview.setAttrs({ x: pt.x, y: pt.y, width: 0, height: 0, visible: true })
  syncDrawPreviewStyle()
  raiseDrawPreview()
  overlayLayer.draw()
}

/** 按当前任务计算绘制预览 bbox（与版面检测同一套吸附/裁剪逻辑）。 */
function computeActiveDrawBbox(
  anchorX: number,
  anchorY: number,
  ptX: number,
  ptY: number,
  snapDisabled: boolean,
) {
  const pg = annotation.page
  if (!pg) return null

  const common = {
    pageW: pg.width,
    pageH: pg.height,
    threshold: snapThreshold(),
    snapDisabled,
  }

  if (task.active === 'table' && drawing.containerId) {
    const container = annotation.elements.find((e) => e.id === drawing.containerId)
    if (!container) return null
    const tc = tableCfg()
    return computeDrawBbox(anchorX, anchorY, ptX, ptY, {
      ...common,
      snapTargets: (container.cells ?? []).map((c) => c.bbox),
      clipBounds: tc.clipToContainer ? container.bbox : undefined,
    })
  }

  if (task.active === 'layout') {
    return computeDrawBbox(anchorX, anchorY, ptX, ptY, {
      ...common,
      snapTargets: annotation.elements.map((e) => e.bbox),
    })
  }

  return null
}

function updateDrawPreview(pt: { x: number; y: number }, snapDisabled: boolean) {
  const result = computeActiveDrawBbox(drawing.x1, drawing.y1, pt.x, pt.y, snapDisabled)
  if (!result) {
    const [bx, by, bx2, by2] = normalizeBBox(drawing.x1, drawing.y1, pt.x, pt.y)
    drawPreview.setAttrs({ x: bx, y: by, width: bx2 - bx, height: by2 - by })
    hideSnapGuides()
  } else {
    const [bx, by, bx2, by2] = result.bbox
    drawPreview.setAttrs({ x: bx, y: by, width: bx2 - bx, height: by2 - by })
    if (snapDisabled) hideSnapGuides()
    else showSnapGuides(result.guides)
  }
  syncDrawPreviewStyle()
  raiseDrawPreview()
  overlayLayer.draw()
}

function isBlankCanvasTarget(target: Konva.Node): boolean {
  // 检查是否是 stage 或背景图像
  if (target === stage || target === bgImage) return true
  // 检查是否是图层（图层也应该被视为空白区域）
  if (target instanceof Konva.Layer) return true
  return false
}

function onPointerDown(e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) {
  const evt = e.evt

  // 中键或按住空格 → 平移
  if ((evt as MouseEvent).button === 1 || spaceDown) {
    stage!.draggable(true)
    spacePanning = true
    updatePanCursor()
    return
  }

  // 左键画框；中键/空格已在上方处理
  if ((evt as MouseEvent).button !== 0) return

  const p = pointerPos()
  const onBlank = isBlankCanvasTarget(e.target as Konva.Node)

  // 图片外空白处：任意任务下点击/拖拽均平移画布
  if (onBlank && p && !pointerInPage(p.x, p.y)) {
    startCanvasPan(e)
    return
  }

  if (task.active === 'table') {
    const pt = pdfPointer()
    if (!pt) return
    // 点击已有细粒度框或 Transformer → 不进入画框
    if (isTableCellOverlayTarget(e.target as Konva.Node)) return
    const tc = tableCfg()
    if (hitTableSubCellAt(annotation.elements, tc, pt.x, pt.y, false)) return
    const container = hitTableContainerAt(annotation.elements, tc, pt.x, pt.y)
    if (!container) return
    annotation.select(container.id)
    annotation.selectTableCell(null)
    beginDrawAt(pt, container.id)
    return
  }

  if (task.active !== 'layout') return
  const pt = pdfPointer()
  if (!pt) return
  if (hitElementAtAny(pt.x, pt.y)) return
  beginDrawAt(pt, null)
}

function onPointerMove(e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) {
  if (drawing.panning && panLastScreen && stage) {
    const sp = screenPos(e)
    stage.position({
      x: stage.x() + sp.x - panLastScreen.x,
      y: stage.y() + sp.y - panLastScreen.y,
    })
    panLastScreen = sp
    stage.batchDraw()
    return
  }
  if (!drawing.active) {
    refreshCanvasCursor(e)
    return
  }
  const pt = pdfPointer()
  if (!pt) return
  // 拖拽超出页面范围 → 取消画框，切换为平移
  if (!pointerInPage(pt.x, pt.y)) {
    resetDrawingState()
    startCanvasPan(e)
    return
  }
  const snapDisabled = (e.evt as MouseEvent).altKey
  updateDrawPreview(pt, snapDisabled)
}

function onPointerUp() {
  stage?.draggable(false)
  spacePanning = false
  updatePanCursor()
  if (drawing.panning) {
    stopCanvasPan()
    if (drawing.active) {
      resetDrawingState()
    }
    overlayLayer.draw()
    return
  }
  if (!drawing.active) return
  const w = drawPreview.width()
  const h = drawPreview.height()
  drawing.active = false
  drawPreview.visible(false)
  hideSnapGuides()
  overlayLayer.draw()
  if (w < 4 || h < 4) return // 太小忽略（视为点击）
  if (!annotation.page) return
  const rawBbox = normalizeBBox(
    drawPreview.x(),
    drawPreview.y(),
    drawPreview.x() + w,
    drawPreview.y() + h,
  ) as BBox
  const pgW = annotation.page.width
  const pgH = annotation.page.height
  const bbox = clampBBox(rawBbox, pgW, pgH)
  if (bbox[2] - bbox[0] < 4 || bbox[3] - bbox[1] < 4) return

  if (task.active === 'table') {
    const containerId = drawing.containerId ?? annotation.selectedId
    drawing.containerId = null
    const container = containerId
      ? annotation.elements.find((e) => e.id === containerId)
      : annotation.selectedElement
    const tc = tableCfg()
    if (!container || !isTableContainerType(tc, container.type)) return
    let cellBbox = bbox
    if (tc.clipToContainer) {
      const clipped = clipBBoxToContainer(bbox, container.bbox)
      if (!clipped) return
      cellBbox = clipped
    }
    if (overlapsExistingTableCell(cellBbox, container.cells)) {
      ElMessage.warning('与已有细粒度框重叠，请在空白区域绘制')
      return
    }
    annotation.addTableCell(container.id, cellBbox, resolveDefaultCellType(tc))
    syncSubCells()
    syncTransformer()
    return
  }

  drawing.containerId = null
  const el = createElement({
    pageId: annotation.page.id,
    docId: annotation.docId!,
    pageIdx: annotation.pageIdx,
    bbox,
    type: projectConfig.config.layout.defaultClassId,
  })
  annotation.addElement(el)
}

/** 当前选中框（含细粒度子框、多选）在 PDF 空间的缩放焦点。 */
function focusPdfPointForZoom(): { x: number; y: number } | null {
  const tableCell = annotation.selectedTableCell
  if (tableCell) {
    const [cx, cy] = bboxCenter(tableCell.bbox)
    return { x: cx, y: cy }
  }
  const ids = annotation.selectedIds.length
    ? annotation.selectedIds
    : annotation.selectedId
      ? [annotation.selectedId]
      : []
  if (!ids.length) return null
  let x1 = Infinity
  let y1 = Infinity
  let x2 = -Infinity
  let y2 = -Infinity
  for (const id of ids) {
    const el = annotation.elements.find((e) => e.id === id)
    if (!el) continue
    const b = el.bbox
    x1 = Math.min(x1, b[0])
    y1 = Math.min(y1, b[1])
    x2 = Math.max(x2, b[2])
    y2 = Math.max(y2, b[3])
  }
  if (!Number.isFinite(x1)) return null
  const [cx, cy] = bboxCenter([x1, y1, x2, y2])
  return { x: cx, y: cy }
}

/** 选中框中心在屏幕上的当前位置（用于工具栏缩放锚点）。 */
function focusScreenAnchorForZoom(): { x: number; y: number } | null {
  const focus = focusPdfPointForZoom()
  if (!focus || !stage) return null
  const scale = stage.scaleX()
  return {
    x: stage.x() + focus.x * scale,
    y: stage.y() + focus.y * scale,
  }
}

/**
 * 应用画布缩放。
 * - screenAnchor：该屏幕点下的 PDF 内容保持不动（滚轮用指针、工具栏用框中心）
 * - 无锚点：以视口中心缩放
 */
function applyCanvasZoom(targetScale: number, screenAnchor?: { x: number; y: number } | null) {
  if (!stage || !containerRef.value) return
  const clamped = clampCanvasZoom(targetScale)
  const oldScale = stage.scaleX()
  if (Math.abs(clamped - oldScale) < 1e-6) return

  const containerW = containerRef.value.clientWidth
  const containerH = containerRef.value.clientHeight

  stage.scale({ x: clamped, y: clamped })

  if (screenAnchor) {
    const anchorPdf = {
      x: (screenAnchor.x - stage.x()) / oldScale,
      y: (screenAnchor.y - stage.y()) / oldScale,
    }
    stage.position({
      x: screenAnchor.x - anchorPdf.x * clamped,
      y: screenAnchor.y - anchorPdf.y * clamped,
    })
  } else {
    const centerPdf = {
      x: (containerW / 2 - stage.x()) / oldScale,
      y: (containerH / 2 - stage.y()) / oldScale,
    }
    stage.position({
      x: containerW / 2 - centerPdf.x * clamped,
      y: containerH / 2 - centerPdf.y * clamped,
    })
  }

  ui.setZoom(clamped)
  syncHairlineStrokes()
  stage.batchDraw()
}

function zoomByFactor(factor: number) {
  if (!stage) return
  const anchor = focusScreenAnchorForZoom()
  applyCanvasZoom(stage.scaleX() * factor, anchor)
}

function zoomIn() {
  zoomByFactor(1.2)
}

function zoomOut() {
  zoomByFactor(1 / 1.2)
}

function resetCanvasZoom() {
  applyCanvasZoom(1)
}

function onWheel(e: Konva.KonvaEventObject<WheelEvent>) {
  e.evt.preventDefault()
  const oldScale = stage!.scaleX()
  const direction = e.evt.deltaY > 0 ? -1 : 1
  const factor = 1.08
  const newScale = direction > 0 ? oldScale * factor : oldScale / factor
  const pointer = stage!.getPointerPosition()
  applyCanvasZoom(newScale, pointer ?? null)
}

function fitStage() {
  if (!stage || !containerRef.value || !annotation.page) return
  const containerW = containerRef.value.clientWidth
  const containerH = containerRef.value.clientHeight

  // Stage 填充整个容器，不裁减图片
  stage.width(containerW)
  stage.height(containerH)

  // 计算适合的缩放比例，让完整图片适应容器
  const fit = Math.min(containerW / annotation.page.width, containerH / annotation.page.height) * 0.95
  const clamped = clampCanvasZoom(fit)

  // 计算缩放后的实际文档尺寸
  const scaledW = annotation.page.width * clamped
  const scaledH = annotation.page.height * clamped

  // 居中显示完整的图片
  stage.scale({ x: clamped, y: clamped })
  stage.position({
    x: (containerW - scaledW) / 2,
    y: (containerH - scaledH) / 2,
  })
  ui.setZoom(clamped)
  syncHairlineStrokes()
  stage.batchDraw()

  console.log('[画布适应] 完整图片显示', {
    文档宽度: annotation.page.width,
    文档高度: annotation.page.height,
    缩放比例: clamped,
    容器宽度: containerW,
    容器高度: containerH
  })
}

function onKeyDown(e: KeyboardEvent) {
  if (e.code !== 'Space' || e.repeat) return
  const t = e.target as HTMLElement | null
  if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return
  e.preventDefault()
  spaceDown = true
  updatePanCursor()
}
function onKeyUp(e: KeyboardEvent) {
  if (e.code !== 'Space') return
  spaceDown = false
  spacePanning = false
  stage?.draggable(false)
  updatePanCursor()
}

// ---- 生命周期 ----
onMounted(() => {
  if (!containerRef.value) {
    console.error('[画框] 容器引用未找到')
    return
  }
  console.log('[画框] 初始化 Konva Stage')
  stage = new Konva.Stage({ container: containerRef.value, width: 800, height: 600 })
  imageLayer = new Konva.Layer()
  boxLayer = new Konva.Layer()
  overlayLayer = new Konva.Layer()
  stage.add(imageLayer, boxLayer, overlayLayer)
  console.log('[画框] Konva Stage 初始化完成')

  transformer = new Konva.Transformer({
    rotateEnabled: false,
    borderStroke: '#409eff',
    borderStrokeWidth: 1,
    anchorStroke: '#409eff',
    anchorSize: 5,
    anchorStrokeWidth: 1,
    keepRatio: false,
    padding: 0,
    anchorStyleFunc: (anchor) => {
      anchor.hitStrokeWidth(Math.max(10, 14 / (stage?.scaleX() ?? 1)))
    },
  })
  transformer.hide()
  overlayLayer.add(transformer)

  drawPreview = new Konva.Rect({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    stroke: '#409eff',
    strokeWidth: 0.75,
    fill: 'transparent',
    visible: false,
    listening: false,
  })
  overlayLayer.add(drawPreview)

  snapVGuide = new Konva.Line({
    points: [0, 0, 0, 0],
    stroke: '#13c2c2',
    strokeWidth: 1,
    dash: [4, 3],
    visible: false,
    listening: false,
  })
  snapHGuide = new Konva.Line({
    points: [0, 0, 0, 0],
    stroke: '#13c2c2',
    strokeWidth: 1,
    dash: [4, 3],
    visible: false,
    listening: false,
  })
  overlayLayer.add(snapVGuide, snapHGuide)

  stage.on('mousedown touchstart', onPointerDown)
  stage.on('mousemove touchmove', onPointerMove)
  stage.on('mouseup touchend', onPointerUp)
  stage.on('wheel', onWheel)
  // 点击空白取消选中
  stage.on('click tap', (e) => {
    if (!isBlankCanvasTarget(e.target as Konva.Node)) return
    const p = pointerPos()
    if (p && !pointerInPage(p.x, p.y)) return
    annotation.select(null)
    syncTransformer()
  })

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', resetDrawingState)
  // 窗口调整大小时重新适应画布
  window.addEventListener('resize', () => {
    fitStage()
  })

  renderImage()
  syncBoxes()
  fitStage()
  updateTaskCursor()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', resetDrawingState)
  window.removeEventListener('resize', fitStage)
  stage?.destroy()
  stage = null
  hideDragHint()
  boxNodes.clear()
  badgeNodes.clear()
  titleBadgeNodes.clear()
  cellNodes.clear()
  ocrTextNodes.clear()
  connectorNodes.length = 0
  crossPageConnectorNodes.length = 0
})

// ---- 响应数据变化 ----
watch(
  () => annotation.elements,
  () => {
    if (!annotation.loaded) return
    syncBoxes()
    syncAllOverlays()
  },
  { deep: true },
)
watch(
  () => annotation.selectedId,
  () => {
    syncBoxes()
  },
)
watch(
  () => annotation.selectedTableCellId,
  () => {
    refreshSubCellVisuals()
  },
)
watch(
  () => [annotation.page?.id, annotation.renderScale, annotation.loaded] as const,
  () => {
    if (!annotation.loaded) return
    renderImage()
    syncBoxes()
    syncAllOverlays()
    fitStage()
  },
)
watch(
  () => projectConfig.config,
  () => {
    applyBgOpacity()
    syncBoxes()
    syncAllOverlays()
  },
  { deep: true },
)
watch(
  () => task.active,
  () => {
    resetDrawingState()
    if (task.active !== 'table' && task.active !== 'ocr') {
      annotation.selectTableCell(null)
    }
    updateTableTransformerBounds()
    applyBgOpacity()
    updateTaskCursor()
    syncBoxes()
    syncAllOverlays()
  },
)
watch(
  () => task.titleOnlyMode,
  () => {
    syncBoxes()
    syncTitleBadges()
  },
)

defineExpose({ fitStage, zoomIn, zoomOut, resetCanvasZoom })
</script>

<template>
  <div ref="containerRef" class="konva-container" />
</template>

<style scoped>
.konva-container {
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.konva-container.cursor-default,
.konva-container.cursor-default :deep(canvas) {
  cursor: default !important;
}
.konva-container.cursor-crosshair,
.konva-container.cursor-crosshair :deep(canvas) {
  cursor: crosshair !important;
}
.konva-container.cursor-grab,
.konva-container.cursor-grab :deep(canvas) {
  cursor: grab !important;
}
.konva-container.cursor-grabbing,
.konva-container.cursor-grabbing :deep(canvas) {
  cursor: grabbing !important;
}
.konva-container.cursor-nwse-resize,
.konva-container.cursor-nwse-resize :deep(canvas) {
  cursor: nwse-resize !important;
}
.konva-container.cursor-nesw-resize,
.konva-container.cursor-nesw-resize :deep(canvas) {
  cursor: nesw-resize !important;
}
.konva-container.cursor-ns-resize,
.konva-container.cursor-ns-resize :deep(canvas) {
  cursor: ns-resize !important;
}
.konva-container.cursor-ew-resize,
.konva-container.cursor-ew-resize :deep(canvas) {
  cursor: ew-resize !important;
}
</style>

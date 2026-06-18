import type {
  ColumnMode,
  CrossPageKind,
  DocCategory,
  DocStatus,
  Language,
  TitleLevel,
} from './enums'
import type { ProjectConfig } from './projectConfig'

/**
 * 数据模型（Phase 1 本地持久化用，字段名对齐 MinerU，后续阶段直接映射 PostgreSQL）。
 * 所有坐标均在 **PDF point 空间**（与渲染 scale 解耦）。
 */

/** 边界框 [x, y, x2, y2]，左上到右下，PDF point。 */
export type BBox = [x: number, y: number, x2: number, y2: number, ...rest: number[]]

/** 项目（顶层容器）。 */
export interface Project {
  id: string
  name: string
  description?: string
  /** 项目级标注任务配置（类别配色、阅读路径等）。 */
  config?: ProjectConfig
  createdAt: string
  updatedAt: string
  // Phase 2: ownerId, members[]
}

/** 文档级元信息（页面之外的整篇属性）。 */
export interface DocumentMeta {
  /** 单栏 / 双栏。 */
  columnMode: ColumnMode
  /** 语言。 */
  language: Language
  /** 文档类别。 */
  category: DocCategory
}

/** 文档（一份 PDF）。 */
export interface Document {
  id: string
  projectId: string
  name: string
  /** 渲染缩放系数（默认 2）。 */
  renderScale: number
  pageCount: number
  meta: DocumentMeta
  status: DocStatus
  /** 原始 PDF 文件在 IndexedDB 的 blob key（Phase 1 可选保留）。 */
  pdfBlobKey?: string
  createdAt: string
  updatedAt: string
}

/** 页（PDF 的一页）。 */
export interface Page {
  id: string
  docId: string
  /** 0 基页码，对齐 MinerU 的 page_idx。 */
  pageIdx: number
  /** 页宽（PDF point，对齐 MinerU page_size[0]）。 */
  width: number
  /** 页高（PDF point，对齐 MinerU page_size[1]）。 */
  height: number
  /** 渲染后的页面位图 blob key。 */
  imageBlobKey?: string
}

/** 表格单元格。 */
export interface TableCell {
  id: string
  bbox: BBox
  /** 表格内细粒度子框（单元格 / 图内文本等）。 */
  type?: string
  row: number
  col: number
  rowSpan?: number
  colSpan?: number
  text?: string
}

/** 跨页续接信息：把本页某元素与相邻页的同语义元素关联。 */
export interface CrossPageLink {
  /** 本元素续接到下一页的元素 id。 */
  linkedTo?: string
  /** 本元素由上一页某元素续接而来。 */
  linkedFrom?: string
  kind: CrossPageKind
}

/** 版面元素（核心标注单元）。 */
export interface Element {
  id: string
  pageId: string
  docId: string
  pageIdx: number
  /** 边界框（PDF point）。 */
  bbox: BBox
  /** 类别（版面检测的 cls，对应项目配置 layout.classes[].id）。 */
  type: string
  /** 阅读顺序序号，页内 1 起；未排序为 null。 */
  rank: number | null
  /** 标题层级（type==='title' 时有效）。 */
  titleLevel: TitleLevel
  /** OCR/识别文本。 */
  text?: string
  /** 容器内细粒度子框（表格单元格 / 图内文本等）。 */
  cells?: TableCell[]
  /** 跨页续接信息。 */
  crossPage?: CrossPageLink
  createdAt: string
  updatedAt: string
}

/** 单页的完整标注快照（持久化单元）。 */
export interface PageAnnotation {
  pageId: string
  elements: Element[]
  schemaVersion: number
  updatedAt: string
}

/** 通用分类的 label/value 选项（用于下拉选择等）。 */
export interface LabelValue<V = string> {
  label: string
  value: V
}

export const SCHEMA_VERSION = 1

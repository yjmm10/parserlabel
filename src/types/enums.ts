/**
 * 枚举与字面量类型。
 *
 * 字段命名刻意对齐 MinerU 解析输出（`type` / `index` / `text_level` / `page_size`），
 * 便于后续阶段直接把 MinerU 预标注结果 1:1 导入为标注数据。
 */

/** 标注任务类型（页面级）。快捷键 F1..F6 切换。 */
export type TaskType = 'layout' | 'reading' | 'title' | 'table' | 'ocr' | 'crosspage'

/** 版面元素类别（cls）。`type` 字段沿用 MinerU 的 block type 词汇表。 */
export type ElementType =
  | 'title'
  | 'text'
  | 'list'
  | 'image'
  | 'table'
  | 'cell'
  | 'formula'
  | 'caption'
  | 'footer'
  | 'header'
  | 'page_no'
  | 'reference'
  | 'unknown'

/** 标题层级（正整数，越小层级越高）。非标题元素为 null。 */
export type TitleLevel = number | null

/** 文档栏数。 */
export type ColumnMode = 'single' | 'double'

/** 文档语言。 */
export type Language = 'zh' | 'en' | 'mixed' | 'other'

/** 文档类别。 */
export type DocCategory = 'magazine' | 'paper' | 'report' | 'article' | 'book' | 'other'

/** 跨页续接元素的种类。 */
export type CrossPageKind = 'paragraph' | 'table'

/** 标注任务元数据（用于工具栏/快捷键/可视化配色）。 */
export interface TaskMeta {
  type: TaskType
  label: string
  /** 全局切换该任务的快捷键（F1..F6）。 */
  hotkey: string
  /** Element Plus 主题色名，用于标签配色。 */
  color: string
}

export const TASKS: TaskMeta[] = [
  { type: 'layout', label: '版面检测', hotkey: 'F1', color: 'primary' },
  { type: 'reading', label: '阅读顺序', hotkey: 'F2', color: 'success' },
  { type: 'title', label: '标题层级', hotkey: 'F3', color: 'warning' },
  { type: 'table', label: '表格单元格', hotkey: 'F4', color: 'danger' },
  { type: 'ocr', label: '文本识别', hotkey: 'F5', color: 'info' },
  { type: 'crosspage', label: '跨页', hotkey: 'F6', color: '' },
]

/** 版面元素类别 → 显示标签 + 配色（用于版面检测任务的分类着色）。 */
export interface ElementClassMeta {
  type: ElementType
  label: string
  /** 16 进制颜色（Konva 描边）。 */
  stroke: string
  /** 16 进制半透明填充。 */
  fill: string
}

export const ELEMENT_CLASSES: ElementClassMeta[] = [
  { type: 'title', label: '标题', stroke: '#1677ff', fill: 'rgba(22,119,255,0.12)' },
  { type: 'text', label: '正文', stroke: '#8c8c8c', fill: 'rgba(140,140,140,0.12)' },
  { type: 'list', label: '列表', stroke: '#722ed1', fill: 'rgba(114,46,209,0.12)' },
  { type: 'image', label: '图片', stroke: '#fa8c16', fill: 'rgba(250,140,22,0.12)' },
  { type: 'table', label: '表格', stroke: '#52c41a', fill: 'rgba(82,196,26,0.12)' },
  { type: 'cell', label: '单元格', stroke: '#73d13d', fill: 'rgba(115,209,61,0.14)' },
  { type: 'formula', label: '公式', stroke: '#13c2c2', fill: 'rgba(19,194,194,0.12)' },
  { type: 'caption', label: '题注', stroke: '#eb2f96', fill: 'rgba(235,47,150,0.10)' },
  { type: 'footer', label: '页脚', stroke: '#595959', fill: 'rgba(89,89,89,0.10)' },
  { type: 'header', label: '页眉', stroke: '#434343', fill: 'rgba(67,67,67,0.10)' },
  { type: 'page_no', label: '页码', stroke: '#9254de', fill: 'rgba(146,84,222,0.10)' },
  { type: 'reference', label: '参考文献', stroke: '#2f54eb', fill: 'rgba(47,84,235,0.10)' },
  { type: 'unknown', label: '未知', stroke: '#bfbfbf', fill: 'rgba(191,191,191,0.10)' },
]

export const CLASS_META_BY_TYPE: Record<ElementType, ElementClassMeta> = ELEMENT_CLASSES.reduce(
  (acc, m) => {
    acc[m.type] = m
    return acc
  },
  {} as Record<ElementType, ElementClassMeta>,
)

/** 标题层级 → 显示标签 + 配色。 */
export const TITLE_LEVELS: { level: 1 | 2 | 3 | 4; label: string; stroke: string; fill: string }[] = [
  { level: 1, label: 'H1', stroke: '#d4380d', fill: 'rgba(212,56,13,0.15)' },
  { level: 2, label: 'H2', stroke: '#fa8c16', fill: 'rgba(250,140,22,0.13)' },
  { level: 3, label: 'H3', stroke: '#faad14', fill: 'rgba(250,173,20,0.12)' },
  { level: 4, label: 'H4', stroke: '#d4b106', fill: 'rgba(212,177,6,0.12)' },
]

/** 文档状态（与后续阶段后端枚举一致）。 */
export type DocStatus = 'pending' | 'in_progress' | 'done' | 'reviewed'

/** 用户角色（Phase 2 多人协同使用，此处仅定义）。 */
export type Role = 'admin' | 'manager' | 'annotator' | 'reviewer'

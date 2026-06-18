import { ELEMENT_CLASSES, TITLE_LEVELS } from './enums'

export const PROJECT_CONFIG_VERSION = 2

/** 版面检测 bbox 填充透明度默认值。 */
export const DEFAULT_LAYOUT_FILL_OPACITY = 0.3

/** 版面检测类别（项目可自由增删）。id 作为元素 type 字段存储。 */
export interface LayoutClassConfig {
  id: string
  label: string
  stroke: string
  /** 填充透明度 0–1（基于 stroke 色生成半透明填充）。 */
  fillOpacity: number
  /** 数字快捷键 1–9；null 表示未绑定。 */
  hotkey: string | null
}

/** 标题层级定义（项目可自由增删）。level 为排序用正整数，越小层级越高。 */
export interface TitleLevelConfig {
  level: number
  label: string
  stroke: string
  fillOpacity: number
}

export interface ReadingConfig {
  pathColor: string
  pathMinWidth: number
  pathMaxWidth: number
  /** 阅读顺序任务下页面背景图不透明度 0–1（不影响 bbox 填充）。 */
  bgOpacity: number
  rankBadgeColor: string
  unrankedBadgeColor: string
}

export interface TableCellClassConfig {
  id: string
  label: string
  stroke: string
  /** 填充透明度 0–1。 */
  fillOpacity: number
  /** 数字快捷键 1–9；null 表示未绑定。 */
  hotkey: string | null
}

export interface TableTaskConfig {
  /** 可作为容器进行细粒度标注的版式类别 id（来自版面检测）。 */
  containerTypes: string[]
  /** 细粒度框默认填充透明度；批量调整时同步写入各类别。 */
  defaultCellFillOpacity: number
  /** 新建细粒度框的默认类别 id。 */
  defaultCellType: string
  /** 绘制结果是否裁剪到容器 bbox（容器作掩码）。 */
  clipToContainer: boolean
  /** 表格任务专属细粒度类别（与版面检测类别独立）。 */
  cellClasses: TableCellClassConfig[]
}

export interface OcrTaskConfig {
  /** F5 文本识别任务下 bbox 整体不透明度（便于透过框看清底图文字）。 */
  bboxOpacity: number
  /** F5 是否在画布上叠加显示 OCR 文本。 */
  showTextOverlay: boolean
  /** 画布 OCR 文本字体（CSS font-family）。 */
  textFontFamily: string
  /** 画布 OCR 文本颜色。 */
  textColor: string
}

/** 项目配置可选的画布 OCR 字体（value 为 CSS font-family）。 */
export const OCR_TEXT_FONT_OPTIONS: { label: string; value: string }[] = [
  { label: '无衬线（默认）', value: 'sans-serif' },
  { label: '衬线', value: 'serif' },
  { label: '微软雅黑', value: '"Microsoft YaHei", sans-serif' },
  { label: '宋体', value: '"SimSun", serif' },
  { label: '黑体', value: '"SimHei", sans-serif' },
  { label: '等宽', value: 'monospace' },
]

export interface CrossPageTaskConfig {
  connectorColor: string
  connectorWidth: number
}

/** 项目级标注任务视觉与交互配置（随项目导出/导入）。 */
export interface ProjectConfig {
  version: number
  layout: {
    /** 填充透明度默认值；批量调整时同步写入各类别。 */
    defaultFillOpacity: number
    /** 新建 bbox 时默认类别（layout.classes[].id）。 */
    defaultClassId: string
    classes: LayoutClassConfig[]
  }
  reading: ReadingConfig
  title: { levels: TitleLevelConfig[] }
  table: TableTaskConfig
  ocr: OcrTaskConfig
  crosspage: CrossPageTaskConfig
}

type LegacyLayoutRow = Partial<LayoutClassConfig> & { type?: string }
type LegacyTitleRow = Partial<TitleLevelConfig>

export function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '').trim()
  if (h.length === 8) {
    const r = parseInt(h.slice(0, 2), 16)
    const g = parseInt(h.slice(2, 4), 16)
    const b = parseInt(h.slice(4, 6), 16)
    const a = parseInt(h.slice(6, 8), 16) / 255
    return `rgba(${r},${g},${b},${Math.min(1, Math.max(0, a))})`
  }
  if (h.length !== 6) return `rgba(64,158,255,${clamp01(alpha)})`
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${clamp01(alpha)})`
}

/** 将颜色（hex / rgb）与透明度合成为 rgba，供 bbox 填充使用。 */
export function colorToRgba(color: string, alpha: number): string {
  const c = color.trim()
  if (c.startsWith('#')) return hexToRgba(c, alpha)
  const m = c.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/)
  if (m) return `rgba(${m[1]},${m[2]},${m[3]},${clamp01(alpha)})`
  return `rgba(64,158,255,${clamp01(alpha)})`
}

function parseFillOpacity(fill: string): number {
  const m = fill.match(/rgba?\([^)]+,\s*([\d.]+)\s*\)/)
  return m ? Number(m[1]) : 0.1
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v))
}

/** 可选的数字类别快捷键（1–9）。 */
export const CLASS_HOTKEY_OPTIONS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

export function normalizeClassHotkey(v: unknown): string | null {
  if (v == null || v === '') return null
  const s = String(v).trim()
  return /^[1-9]$/.test(s) ? s : null
}

export function nextAvailableClassHotkey(
  used: Iterable<string | null | undefined>,
): string | null {
  const set = new Set(
    [...used].filter((k): k is string => k != null && k !== '').map(String),
  )
  for (const k of CLASS_HOTKEY_OPTIONS) {
    if (!set.has(k)) return k
  }
  return null
}

function resolveClassHotkeyOnImport(
  item: { hotkey?: unknown },
  index: number,
  legacyWithoutHotkeys: boolean,
): string | null {
  if ('hotkey' in item) return normalizeClassHotkey(item.hotkey)
  if (legacyWithoutHotkeys && index < CLASS_HOTKEY_OPTIONS.length) {
    return CLASS_HOTKEY_OPTIONS[index]
  }
  return null
}

/** 规范化版面类别列表（去重、兼容旧字段 type）。 */
export function normalizeLayoutClasses(raw: LegacyLayoutRow[]): LayoutClassConfig[] {
  const seen = new Set<string>()
  const result: LayoutClassConfig[] = []
  const legacyWithoutHotkeys = !raw.some((item) => 'hotkey' in item)
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    const id = String(item.id ?? item.type ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
    if (!id || seen.has(id)) continue
    seen.add(id)
    result.push({
      id,
      label: (item.label ?? id).trim() || id,
      stroke: item.stroke ?? '#595959',
      fillOpacity: clamp01(item.fillOpacity ?? DEFAULT_LAYOUT_FILL_OPACITY),
      hotkey: resolveClassHotkeyOnImport(item, i, legacyWithoutHotkeys),
    })
  }
  return result
}

/** 规范化标题层级列表（去重、按 level 升序）。 */
export function normalizeTitleLevels(raw: LegacyTitleRow[]): TitleLevelConfig[] {
  const seen = new Set<number>()
  const result: TitleLevelConfig[] = []
  for (const item of raw) {
    const level = Math.round(Number(item.level))
    if (!Number.isFinite(level) || level < 1 || seen.has(level)) continue
    seen.add(level)
    result.push({
      level,
      label: (item.label ?? `H${level}`).trim() || `H${level}`,
      stroke: item.stroke ?? '#409eff',
      fillOpacity: clamp01(item.fillOpacity ?? 0.12),
    })
  }
  return result.sort((a, b) => a.level - b.level)
}

/** 规范化表格细粒度类别列表。 */
export function normalizeTableCellClasses(
  raw: Partial<TableCellClassConfig>[],
): TableCellClassConfig[] {
  const seen = new Set<string>()
  const result: TableCellClassConfig[] = []
  const legacyWithoutHotkeys = !raw.some((item) => 'hotkey' in item)
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    const id = String(item.id ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
    if (!id || seen.has(id)) continue
    seen.add(id)
    result.push({
      id,
      label: (item.label ?? id).trim() || id,
      stroke: item.stroke ?? '#409eff',
      fillOpacity: clamp01(item.fillOpacity ?? DEFAULT_TABLE_CELL_FILL_OPACITY),
      hotkey: resolveClassHotkeyOnImport(item, i, legacyWithoutHotkeys),
    })
  }
  return result
}

export function resolveDefaultTableCellType(
  classes: TableCellClassConfig[],
  preferred?: string | null,
): string {
  if (!classes.length) return 'cell'
  const want = preferred?.trim().toLowerCase()
  if (want && classes.some((c) => c.id === want)) return want
  const cell = classes.find((c) => c.id === 'cell')
  return cell?.id ?? classes[0].id
}

/** 解析有效的默认版面类别 id（不存在时回落到 text 或列表首项）。 */
export function resolveDefaultLayoutClassId(
  classes: LayoutClassConfig[],
  preferred?: string | null,
): string {
  if (!classes.length) return 'unknown'
  const want = preferred?.trim().toLowerCase()
  if (want && classes.some((c) => c.id === want)) return want
  const text = classes.find((c) => c.id === 'text')
  return text?.id ?? classes[0].id
}

/** 文本识别任务 bbox 默认不透明度。 */
export const DEFAULT_OCR_BBOX_OPACITY = 0.45

/** 表格细粒度框填充透明度默认值。 */
export const DEFAULT_TABLE_CELL_FILL_OPACITY = 0.14

export function defaultProjectConfig(): ProjectConfig {
  return {
    version: PROJECT_CONFIG_VERSION,
    layout: {
      defaultFillOpacity: DEFAULT_LAYOUT_FILL_OPACITY,
      defaultClassId: 'text',
      classes: ELEMENT_CLASSES.map((c, i) => ({
        id: c.type,
        label: c.label,
        stroke: c.stroke,
        fillOpacity: DEFAULT_LAYOUT_FILL_OPACITY,
        hotkey: i < CLASS_HOTKEY_OPTIONS.length ? CLASS_HOTKEY_OPTIONS[i] : null,
      })),
    },
    reading: {
      pathColor: '#67c23a',
      pathMinWidth: 2,
      pathMaxWidth: 9,
      bgOpacity: 1,
      rankBadgeColor: '#67c23a',
      unrankedBadgeColor: '#e6a23c',
    },
    title: {
      levels: TITLE_LEVELS.map((t) => ({
        level: t.level,
        label: t.label,
        stroke: t.stroke,
        fillOpacity: parseFillOpacity(t.fill),
      })),
    },
    table: {
      containerTypes: ['table', 'image'],
      defaultCellFillOpacity: DEFAULT_TABLE_CELL_FILL_OPACITY,
      defaultCellType: 'cell',
      clipToContainer: true,
      cellClasses: [
        { id: 'cell', label: '单元格', stroke: '#73d13d', fillOpacity: DEFAULT_TABLE_CELL_FILL_OPACITY, hotkey: '1' },
        { id: 'text', label: '图内文本', stroke: '#8c8c8c', fillOpacity: 0.1, hotkey: '2' },
      ],
    },
    ocr: {
      bboxOpacity: DEFAULT_OCR_BBOX_OPACITY,
      showTextOverlay: true,
      textFontFamily: 'sans-serif',
      textColor: '#303133',
    },
    crosspage: {
      connectorColor: '#722ed1',
      connectorWidth: 2,
    },
  }
}

type LegacyOcrConfig = Partial<OcrTaskConfig> & {
  textStroke?: string
  textFillOpacity?: number
  unrankedOpacity?: number
}

function resolveOcrTextFontFamily(partial: LegacyOcrConfig, base: OcrTaskConfig): string {
  const raw = partial.textFontFamily?.trim()
  if (raw) return raw
  return base.textFontFamily
}

function resolveOcrTextColor(partial: LegacyOcrConfig, base: OcrTaskConfig): string {
  const raw = partial.textColor?.trim() || partial.textStroke?.trim()
  if (raw) return raw
  return base.textColor
}

function resolveTableConfig(
  partial?: Partial<TableTaskConfig> & { cellTypes?: string[] } | null,
): TableTaskConfig {
  const base = defaultProjectConfig().table
  if (!partial) return base
  const legacy = partial as Partial<TableTaskConfig> & {
    stroke?: string
    cellFillOpacity?: number
    cellTypes?: string[]
  }
  const containerTypes =
    partial.containerTypes && partial.containerTypes.length > 0
      ? [...partial.containerTypes]
      : base.containerTypes
  const cellClasses =
    partial.cellClasses && partial.cellClasses.length > 0
      ? normalizeTableCellClasses(partial.cellClasses)
      : legacy.cellTypes && legacy.cellTypes.length > 0
        ? normalizeTableCellClasses(
            legacy.cellTypes.map((id) => ({
              id,
              label: id,
              stroke: '#409eff',
              fillOpacity: base.defaultCellFillOpacity,
            })),
          )
        : base.cellClasses.map((c) => ({ ...c }))
  void legacy.stroke
  void legacy.cellFillOpacity
  return {
    containerTypes,
    defaultCellFillOpacity: clamp01(
      partial.defaultCellFillOpacity ?? base.defaultCellFillOpacity,
    ),
    defaultCellType: resolveDefaultTableCellType(
      cellClasses,
      partial.defaultCellType ?? base.defaultCellType,
    ),
    clipToContainer: partial.clipToContainer ?? base.clipToContainer,
    cellClasses,
  }
}

function resolveOcrConfig(partial?: LegacyOcrConfig | null): OcrTaskConfig {
  const base = defaultProjectConfig().ocr
  if (!partial) return base
  const bboxOpacity = clamp01(
    partial.bboxOpacity ?? partial.unrankedOpacity ?? partial.textFillOpacity ?? base.bboxOpacity,
  )
  return {
    bboxOpacity,
    showTextOverlay: partial.showTextOverlay ?? base.showTextOverlay,
    textFontFamily: resolveOcrTextFontFamily(partial, base),
    textColor: resolveOcrTextColor(partial, base),
  }
}

/**
 * 合并项目配置：已保存的类别/层级列表以项目为准（可增删），
 * 未配置的任务段回落到默认值。
 */
export function resolveProjectConfig(partial?: Partial<ProjectConfig> | null): ProjectConfig {
  const base = defaultProjectConfig()
  if (!partial) return base

  const layoutRaw = partial.layout?.classes
  const titleRaw = partial.title?.levels
  const normalizedClasses =
    layoutRaw && layoutRaw.length > 0
      ? normalizeLayoutClasses(layoutRaw as LegacyLayoutRow[])
      : base.layout.classes.map((c) => ({ ...c }))

  const { unrankedOpacity: _legacyReadingDim, ...readingRest } = {
    ...base.reading,
    ...partial.reading,
  } as typeof base.reading & { unrankedOpacity?: number }

  return {
    version: partial.version ?? base.version,
    layout: {
      defaultFillOpacity: clamp01(
        partial.layout?.defaultFillOpacity ?? base.layout.defaultFillOpacity,
      ),
      defaultClassId: resolveDefaultLayoutClassId(
        normalizedClasses,
        partial.layout?.defaultClassId ?? base.layout.defaultClassId,
      ),
      classes: normalizedClasses,
    },
    title: {
      levels:
        titleRaw && titleRaw.length > 0
          ? normalizeTitleLevels(titleRaw as LegacyTitleRow[])
          : base.title.levels,
    },
    reading: readingRest,
    table: resolveTableConfig(partial.table),
    ocr: resolveOcrConfig(partial.ocr as LegacyOcrConfig | undefined),
    crosspage: { ...base.crosspage, ...partial.crosspage },
  }
}

export function tableCellClassMeta(
  config: ProjectConfig,
  typeId: string,
): { label: string; stroke: string; fill: string } {
  const c = config.table.cellClasses.find((x) => x.id === typeId)
  const stroke = c?.stroke ?? '#409eff'
  const fillOpacity = c?.fillOpacity ?? config.table.defaultCellFillOpacity
  return {
    label: c?.label ?? typeId,
    stroke,
    fill: colorToRgba(stroke, fillOpacity),
  }
}

export function layoutClassMeta(
  config: ProjectConfig,
  typeId: string,
): { label: string; stroke: string; fill: string } {
  const c = config.layout.classes.find((x) => x.id === typeId)
  const stroke = c?.stroke ?? '#595959'
  const fillOpacity = c?.fillOpacity ?? config.layout.defaultFillOpacity
  return {
    label: c?.label ?? typeId,
    stroke,
    fill: colorToRgba(stroke, fillOpacity),
  }
}

export function titleLevelMeta(
  config: ProjectConfig,
  level: number,
): { label: string; stroke: string; fill: string } {
  const t = config.title.levels.find((x) => x.level === level)
  const stroke = t?.stroke ?? '#409eff'
  return {
    label: t?.label ?? `L${level}`,
    stroke,
    fill: colorToRgba(stroke, t?.fillOpacity ?? 0.12),
  }
}

/** 校验配置合法性，返回错误信息；通过则返回 null。 */
export function validateProjectConfig(config: ProjectConfig): string | null {
  if (!config.layout.classes.length) return '至少保留一个版面类别'
  if (!config.title.levels.length) return '至少保留一个标题层级'

  const ids = new Set<string>()
  const layoutHotkeys = new Set<string>()
  for (const c of config.layout.classes) {
    const id = c.id.trim().toLowerCase()
    if (!id) return '版面类别 id 不能为空'
    if (!/^[a-z][a-z0-9_]*$/.test(id)) {
      return `版面类别 id「${c.id}」仅允许小写字母、数字与下划线，且以字母开头`
    }
    if (ids.has(id)) return `重复的版面类别 id：${c.id}`
    ids.add(id)
    if (c.hotkey) {
      if (layoutHotkeys.has(c.hotkey)) return `版面类别快捷键「${c.hotkey}」重复绑定`
      layoutHotkeys.add(c.hotkey)
    }
  }

  const levels = new Set<number>()
  for (const l of config.title.levels) {
    if (!Number.isFinite(l.level) || l.level < 1) return '标题层级须为正整数'
    if (levels.has(l.level)) return `重复的标题层级：${l.level}`
    levels.add(l.level)
  }

  if (config.reading.pathMinWidth > config.reading.pathMaxWidth) {
    return '阅读路径最细宽度不能大于最粗宽度'
  }
  if (!config.table.containerTypes.length) return '表格任务至少配置一个容器类别'
  if (!config.table.cellClasses.length) return '表格任务至少配置一个细粒度类别'

  const cellIds = new Set<string>()
  const cellHotkeys = new Set<string>()
  for (const c of config.table.cellClasses) {
    const id = c.id.trim().toLowerCase()
    if (!id) return '细粒度类别 id 不能为空'
    if (!/^[a-z][a-z0-9_]*$/.test(id)) {
      return `细粒度类别 id「${c.id}」仅允许小写字母、数字与下划线，且以字母开头`
    }
    if (cellIds.has(id)) return `重复的细粒度类别 id：${c.id}`
    cellIds.add(id)
    if (c.hotkey) {
      if (cellHotkeys.has(c.hotkey)) return `细粒度类别快捷键「${c.hotkey}」重复绑定`
      cellHotkeys.add(c.hotkey)
    }
  }
  if (!cellIds.has(config.table.defaultCellType)) {
    return '表格默认细粒度类别须在已配置类别中'
  }
  return null
}

export function nextLayoutClassId(existing: LayoutClassConfig[]): string {
  let n = 1
  while (existing.some((c) => c.id === `custom_${n}`)) n++
  return `custom_${n}`
}

export function nextTitleLevel(existing: TitleLevelConfig[]): number {
  const used = new Set(existing.map((l) => l.level))
  let n = 1
  while (used.has(n)) n++
  return n
}

export function applyTableCellFillOpacityBatch(
  table: ProjectConfig['table'],
  opacity: number,
): ProjectConfig['table'] {
  const v = clamp01(opacity)
  return {
    ...table,
    defaultCellFillOpacity: v,
    cellClasses: table.cellClasses.map((c) => ({ ...c, fillOpacity: v })),
  }
}

export function nextTableCellClassId(existing: TableCellClassConfig[]): string {
  let n = 1
  while (existing.some((c) => c.id === `sub_${n}`)) n++
  return `sub_${n}`
}

export function createTableCellClass(
  existing: TableCellClassConfig[],
  defaultFillOpacity = DEFAULT_TABLE_CELL_FILL_OPACITY,
): TableCellClassConfig {
  const id = nextTableCellClassId(existing)
  return {
    id,
    label: '新细粒度类别',
    stroke: '#73d13d',
    fillOpacity: defaultFillOpacity,
    hotkey: nextAvailableClassHotkey(existing.map((c) => c.hotkey)),
  }
}

/** 将全部版面类别的填充透明度设为同一值。 */
export function applyLayoutFillOpacityBatch(
  layout: ProjectConfig['layout'],
  opacity: number,
): ProjectConfig['layout'] {
  const v = clamp01(opacity)
  return {
    defaultFillOpacity: v,
    defaultClassId: layout.defaultClassId,
    classes: layout.classes.map((c) => ({ ...c, fillOpacity: v })),
  }
}

export function createLayoutClass(
  existing: LayoutClassConfig[],
  defaultFillOpacity = DEFAULT_LAYOUT_FILL_OPACITY,
): LayoutClassConfig {
  const id = nextLayoutClassId(existing)
  return {
    id,
    label: '新类别',
    stroke: '#8c8c8c',
    fillOpacity: defaultFillOpacity,
    hotkey: nextAvailableClassHotkey(existing.map((c) => c.hotkey)),
  }
}

export function createTitleLevel(existing: TitleLevelConfig[]): TitleLevelConfig {
  const level = nextTitleLevel(existing)
  return { level, label: `H${level}`, stroke: '#faad14', fillOpacity: 0.12 }
}

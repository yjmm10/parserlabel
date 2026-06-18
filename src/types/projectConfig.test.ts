import { describe, expect, it } from 'vitest'
import {
  createLayoutClass,
  createTitleLevel,
  defaultProjectConfig,
  applyLayoutFillOpacityBatch,
  hexToRgba,
  normalizeLayoutClasses,
  normalizeTableCellClasses,
  normalizeTitleLevels,
  resolveDefaultLayoutClassId,
  resolveProjectConfig,
  validateProjectConfig,
} from '@/types/projectConfig'

describe('projectConfig', () => {
  it('hexToRgba converts hex to rgba', () => {
    expect(hexToRgba('#409eff', 0.5)).toBe('rgba(64,158,255,0.5)')
  })

  it('resolveProjectConfig returns defaults when partial is missing', () => {
    const cfg = resolveProjectConfig()
    expect(cfg.layout.classes.length).toBe(defaultProjectConfig().layout.classes.length)
    expect(cfg.layout.defaultFillOpacity).toBe(0.3)
    expect(cfg.layout.defaultClassId).toBe('text')
    expect(cfg.layout.classes.every((c) => c.fillOpacity === 0.3)).toBe(true)
    expect(cfg.reading.pathColor).toBe('#67c23a')
  })

  it('resolveProjectConfig merges partial reading settings', () => {
    const cfg = resolveProjectConfig({
      reading: { pathColor: '#ff0000', bgOpacity: 0.5 },
    } as never)
    expect(cfg.reading.pathColor).toBe('#ff0000')
    expect(cfg.reading.bgOpacity).toBe(0.5)
    expect(cfg.reading.pathMinWidth).toBe(2)
  })

  it('resolveOcrConfig migrates legacy unrankedOpacity to bboxOpacity', () => {
    const cfg = resolveProjectConfig({
      ocr: { unrankedOpacity: 0.6 },
    } as never)
    expect(cfg.ocr.bboxOpacity).toBe(0.6)
  })

  it('resolveProjectConfig defaults ocr bbox opacity', () => {
    const cfg = resolveProjectConfig()
    expect(cfg.ocr.bboxOpacity).toBe(0.45)
    expect(cfg.ocr.showTextOverlay).toBe(true)
    expect(cfg.ocr.textFontFamily).toBe('sans-serif')
    expect(cfg.ocr.textColor).toBe('#303133')
  })

  it('resolveOcrConfig migrates legacy textStroke to textColor', () => {
    const cfg = resolveProjectConfig({
      ocr: { textStroke: '#ff0000' },
    } as never)
    expect(cfg.ocr.textColor).toBe('#ff0000')
  })

  it('resolveProjectConfig preserves table container and cell types', () => {
    const cfg = resolveProjectConfig({
      table: {
        containerTypes: ['table'],
        defaultCellFillOpacity: 0.2,
        defaultCellType: 'text',
        clipToContainer: true,
        cellClasses: [
          { id: 'cell', label: '单元格', stroke: '#000', fillOpacity: 0.1, hotkey: null },
          { id: 'text', label: '图内文本', stroke: '#f00', fillOpacity: 0.15, hotkey: null },
        ],
      },
    })
    expect(cfg.table.containerTypes).toEqual(['table'])
    expect(cfg.table.defaultCellType).toBe('text')
    expect(cfg.table.cellClasses).toHaveLength(2)
  })

  it('resolveTableConfig migrates legacy cellTypes to cellClasses', () => {
    const cfg = resolveProjectConfig({
      table: { cellTypes: ['cell', 'custom_sub'] },
    } as never)
    expect(cfg.table.cellClasses.map((c) => c.id)).toEqual(['cell', 'custom_sub'])
  })

  it('applyLayoutFillOpacityBatch sets all classes and default', () => {
    const base = defaultProjectConfig()
    const next = applyLayoutFillOpacityBatch(base.layout, 0.5)
    expect(next.defaultFillOpacity).toBe(0.5)
    expect(next.classes.every((c) => c.fillOpacity === 0.5)).toBe(true)
  })

  it('resolveDefaultLayoutClassId falls back when preferred is missing', () => {
    const classes = [
      { id: 'paragraph', label: '段落', stroke: '#000', fillOpacity: 0.3, hotkey: null },
      { id: 'figure', label: '插图', stroke: '#f00', fillOpacity: 0.3, hotkey: null },
    ]
    expect(resolveDefaultLayoutClassId(classes, 'missing')).toBe('paragraph')
    expect(resolveDefaultLayoutClassId(classes, 'figure')).toBe('figure')
  })

  it('resolveProjectConfig preserves custom default class', () => {
    const cfg = resolveProjectConfig({
      layout: {
        defaultFillOpacity: 0.3,
        defaultClassId: 'figure',
        classes: [
          { id: 'paragraph', label: '段落', stroke: '#000', fillOpacity: 0.2, hotkey: null },
          { id: 'figure', label: '插图', stroke: '#ff00ff', fillOpacity: 0.15, hotkey: null },
        ],
      },
    })
    expect(cfg.layout.defaultClassId).toBe('figure')
  })

  it('resolveProjectConfig uses saved layout list as-is (custom project)', () => {
    const cfg = resolveProjectConfig({
      layout: {
        defaultFillOpacity: 0.4,
        defaultClassId: 'paragraph',
        classes: [
          { id: 'paragraph', label: '段落', stroke: '#000000', fillOpacity: 0.2, hotkey: null },
          { id: 'figure', label: '插图', stroke: '#ff00ff', fillOpacity: 0.15, hotkey: null },
        ],
      },
    })
    expect(cfg.layout.classes).toHaveLength(2)
    expect(cfg.layout.classes[0].id).toBe('paragraph')
  })

  it('normalizeLayoutClasses migrates legacy type field', () => {
    const rows = normalizeLayoutClasses([
      { type: 'text', label: '段落', stroke: '#000', fillOpacity: 0.1 },
    ])
    expect(rows[0].id).toBe('text')
  })

  it('normalizeTitleLevels dedupes and sorts', () => {
    const rows = normalizeTitleLevels([
      { level: 3, label: 'H3', stroke: '#f00', fillOpacity: 0.1 },
      { level: 1, label: 'H1', stroke: '#0f0', fillOpacity: 0.1 },
      { level: 3, label: 'dup', stroke: '#00f', fillOpacity: 0.1 },
    ])
    expect(rows.map((r) => r.level)).toEqual([1, 3])
  })

  it('validateProjectConfig rejects empty layout classes', () => {
    const cfg = defaultProjectConfig()
    cfg.layout.classes = []
    expect(validateProjectConfig(cfg)).toMatch(/至少保留/)
  })

  it('create helpers produce unique ids/levels', () => {
    const base = defaultProjectConfig().layout.classes.slice(0, 2)
    const next = createLayoutClass(base)
    expect(base.some((c) => c.id === next.id)).toBe(false)
    expect(next.fillOpacity).toBe(0.3)
    expect(next.hotkey).toBe('3')
    const lv = createTitleLevel([{ level: 1, label: 'H1', stroke: '#f00', fillOpacity: 0.1 }])
    expect(lv.level).toBe(2)
  })

  it('normalizeLayoutClasses assigns sequential hotkeys for legacy configs', () => {
    const rows = normalizeLayoutClasses([
      { id: 'a', label: 'A', stroke: '#000', fillOpacity: 0.1 },
      { id: 'b', label: 'B', stroke: '#f00', fillOpacity: 0.1 },
    ])
    expect(rows.map((r) => r.hotkey)).toEqual(['1', '2'])
  })

  it('normalizeLayoutClasses preserves explicit hotkeys', () => {
    const rows = normalizeLayoutClasses([
      { id: 'a', label: 'A', stroke: '#000', fillOpacity: 0.1, hotkey: '3' },
      { id: 'b', label: 'B', stroke: '#f00', fillOpacity: 0.1, hotkey: null },
    ])
    expect(rows[0].hotkey).toBe('3')
    expect(rows[1].hotkey).toBeNull()
  })

  it('normalizeTableCellClasses assigns sequential hotkeys for legacy configs', () => {
    const rows = normalizeTableCellClasses([
      { id: 'cell', label: '单元格', stroke: '#000', fillOpacity: 0.1 },
      { id: 'text', label: '文本', stroke: '#f00', fillOpacity: 0.1 },
    ])
    expect(rows.map((r) => r.hotkey)).toEqual(['1', '2'])
  })

  it('validateProjectConfig rejects duplicate layout hotkeys', () => {
    const cfg = defaultProjectConfig()
    cfg.layout.classes[0].hotkey = '1'
    cfg.layout.classes[1].hotkey = '1'
    expect(validateProjectConfig(cfg)).toMatch(/快捷键.*重复/)
  })

  it('validateProjectConfig rejects duplicate table cell hotkeys', () => {
    const cfg = defaultProjectConfig()
    cfg.table.cellClasses[0].hotkey = '2'
    cfg.table.cellClasses[1].hotkey = '2'
    expect(validateProjectConfig(cfg)).toMatch(/快捷键.*重复/)
  })
})

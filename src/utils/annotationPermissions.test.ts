import { describe, expect, it } from 'vitest'
import { bboxDeleteTarget } from './annotationPermissions'

describe('bboxDeleteTarget', () => {
  it('allows layout element delete in layout task', () => {
    expect(bboxDeleteTarget('layout', null)).toBe('layout-element')
    expect(bboxDeleteTarget('layout', 'cell-1')).toBe('layout-element')
  })

  it('allows table cell delete only when sub-cell selected', () => {
    expect(bboxDeleteTarget('table', 'cell-1')).toBe('table-cell')
    expect(bboxDeleteTarget('table', null)).toBeNull()
  })

  it('denies bbox delete in non-drawing tasks', () => {
    for (const task of ['reading', 'title', 'ocr', 'crosspage'] as const) {
      expect(bboxDeleteTarget(task, null)).toBeNull()
      expect(bboxDeleteTarget(task, 'cell-1')).toBeNull()
    }
  })
})

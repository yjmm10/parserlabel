import { describe, expect, it } from 'vitest'
import type { Element, BBox } from '@/types/models'
import type { TableTaskConfig } from '@/types/projectConfig'
import {
  clipBBoxToContainer,
  constrainDrawBBoxInContainer,
  computeTableCellDrawBbox,
  getOcrDisplayItems,
  hasActiveSubBoxes,
  hitTableSubCellAt,
  isTableContainerType,
  overlapsExistingTableCell,
} from '@/utils/tableSubBoxes'
import { computeDrawBbox } from '@/utils/geometry'

const tableConfig: TableTaskConfig = {
  containerTypes: ['table', 'image'],
  defaultCellFillOpacity: 0.14,
  defaultCellType: 'cell',
  clipToContainer: true,
  cellClasses: [
    { id: 'cell', label: '单元格', stroke: '#73d13d', fillOpacity: 0.14, hotkey: '1' },
    { id: 'text', label: '图内文本', stroke: '#8c8c8c', fillOpacity: 0.1, hotkey: '2' },
  ],
}

function el(partial: Partial<Element> & Pick<Element, 'id' | 'type' | 'bbox'>): Element {
  return {
    pageId: 'p1',
    docId: 'd1',
    pageIdx: 0,
    rank: null,
    titleLevel: null,
    createdAt: '',
    updatedAt: '',
    ...partial,
  }
}

describe('tableSubBoxes', () => {
  it('isTableContainerType respects config', () => {
    expect(isTableContainerType(tableConfig, 'table')).toBe(true)
    expect(isTableContainerType(tableConfig, 'text')).toBe(false)
  })

  it('hasActiveSubBoxes is true when container has cell children', () => {
    const table = el({
      id: 't1',
      type: 'table',
      bbox: [0, 0, 100, 100],
      cells: [{ id: 'c1', bbox: [1, 1, 10, 10], type: 'cell', row: 1, col: 1 }],
    })
    expect(hasActiveSubBoxes(table, tableConfig)).toBe(true)
  })

  it('getOcrDisplayItems shows sub-boxes instead of container when present', () => {
    const elements = [
      el({
        id: 't1',
        type: 'table',
        bbox: [0, 0, 100, 100],
        cells: [
          { id: 'c1', bbox: [1, 1, 40, 40], type: 'cell', row: 1, col: 1, text: 'a' },
          { id: 'c2', bbox: [50, 1, 90, 40], type: 'text', row: 2, col: 1 },
        ],
      }),
      el({ id: 'p1', type: 'text', bbox: [0, 120, 80, 140], text: 'para' }),
    ]
    const items = getOcrDisplayItems(elements, tableConfig)
    expect(items).toHaveLength(3)
    expect(items.some((i) => i.key === 't1')).toBe(false)
    expect(items.find((i) => i.cellId === 'c1')?.text).toBe('a')
    expect(items.find((i) => i.key === 'p1')?.type).toBe('text')
  })

  it('getOcrDisplayItems shows container when no sub-boxes', () => {
    const image = el({ id: 'i1', type: 'image', bbox: [0, 0, 50, 50] })
    const items = getOcrDisplayItems([image], tableConfig)
    expect(items).toHaveLength(1)
    expect(items[0].key).toBe('i1')
    expect(items[0].cellId).toBeNull()
  })

  it('hitTableSubCellAt returns smallest containing cell', () => {
    const elements = [
      el({
        id: 't1',
        type: 'table',
        bbox: [0, 0, 100, 100],
        cells: [
          { id: 'c1', bbox: [0, 0, 100, 100], type: 'cell', row: 1, col: 1 },
          { id: 'c2', bbox: [10, 10, 30, 30], type: 'cell', row: 1, col: 2 },
        ],
      }),
    ]
    const hit = hitTableSubCellAt(elements, tableConfig, 15, 15)
    expect(hit?.cellId).toBe('c2')
  })

  it('clipBBoxToContainer intersects with container', () => {
    const clipped = clipBBoxToContainer([0, 0, 50, 50], [10, 10, 100, 100])
    expect(clipped).toEqual([10, 10, 50, 50])
  })

  it('constrainDrawBBoxInContainer clamps pointer to container while keeping anchor', () => {
    const container: [number, number, number, number] = [10, 10, 100, 100]
    const box = constrainDrawBBoxInContainer(20, 20, 150, 80, container)
    expect(box).toEqual([20, 20, 100, 80])
  })

  it('computeDrawBbox snaps to siblings within container bounds', () => {
    const container: [number, number, number, number] = [10, 10, 110, 110]
    const sibling: [number, number, number, number] = [10, 10, 50, 50]
    const result = computeDrawBbox(20, 20, 48, 90, {
      snapTargets: [sibling],
      pageW: 200,
      pageH: 200,
      threshold: 6,
      snapDisabled: false,
      clipBounds: container,
    })
    expect(result.bbox[0]).toBe(20)
    expect(result.bbox[2]).toBe(50)
    expect(result.guides.vLines).toContain(50)
  })

  it('computeDrawBbox keeps anchor inside container when clipped', () => {
    const container: [number, number, number, number] = [10, 10, 100, 100]
    const result = computeDrawBbox(20, 20, 150, 80, {
      snapTargets: [],
      pageW: 200,
      pageH: 200,
      threshold: 6,
      snapDisabled: true,
      clipBounds: container,
    })
    expect(result.bbox).toEqual([20, 20, 100, 80])
  })

  it('computeTableCellDrawBbox delegates to computeDrawBbox', () => {
    const container: [number, number, number, number] = [10, 10, 100, 100]
    const result = computeTableCellDrawBbox(20, 20, 150, 80, container, [], 200, 200, {
      clipToContainer: true,
      snapDisabled: true,
      threshold: 6,
    })
    expect(result.bbox).toEqual([20, 20, 100, 80])
  })

  it('hitTableSubCellAt interiorOnly ignores border hits', () => {
    const elements = [
      el({
        id: 't1',
        type: 'table',
        bbox: [0, 0, 100, 100],
        cells: [{ id: 'c1', bbox: [10, 10, 50, 50], type: 'cell', row: 1, col: 1 }],
      }),
    ]
    expect(hitTableSubCellAt(elements, tableConfig, 10, 30, true)).toBeNull()
    expect(hitTableSubCellAt(elements, tableConfig, 10, 30, false)?.cellId).toBe('c1')
  })

  it('overlapsExistingTableCell detects significant overlap', () => {
    const cells = [{ id: 'c1', bbox: [10, 10, 50, 50] as BBox, type: 'cell', row: 1, col: 1 }]
    expect(overlapsExistingTableCell([30, 30, 70, 70], cells)).toBe(true)
    expect(overlapsExistingTableCell([50, 10, 90, 50], cells)).toBe(false)
  })
})

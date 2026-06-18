import { describe, expect, it } from 'vitest'
import {
  polylineLength,
  progressivePathSegments,
  readingOrderPath,
  READING_PATH_WIDTH,
} from './readingConnectors'
import type { Element } from '@/types/models'

function el(id: string, bbox: [number, number, number, number], rank: number): Element {
  return {
    id,
    pageId: 'p',
    docId: 'd',
    pageIdx: 0,
    bbox,
    type: 'text',
    rank,
    titleLevel: null,
    createdAt: '',
    updatedAt: '',
  }
}

describe('readingOrderPath', () => {
  it('按 rank 连接各 bbox 中心', () => {
    const path = readingOrderPath([
      el('a', [0, 0, 100, 50], 2),
      el('b', [0, 60, 100, 110], 1),
      el('c', [0, 120, 100, 170], 3),
    ])
    expect(path).not.toBeNull()
    expect(path!.centers.map((c) => c.rank)).toEqual([1, 2, 3])
    expect(path!.points).toEqual([50, 85, 50, 25, 50, 145])
  })

  it('少于 2 个排序元素返回 null', () => {
    expect(readingOrderPath([el('a', [0, 0, 10, 10], 1)])).toBeNull()
  })
})

describe('progressivePathSegments', () => {
  it('线宽从 min 增至 max，与段数无关', () => {
    const short = progressivePathSegments([0, 0, 100, 0], 2, 9, 20)
    const long = progressivePathSegments([0, 0, 100, 0, 200, 0], 2, 9, 20)
    expect(short[short.length - 1].strokeWidth).toBeCloseTo(9, 1)
    expect(long[long.length - 1].strokeWidth).toBeCloseTo(9, 1)
    expect(short[0].strokeWidth).toBeLessThan(short[short.length - 1].strokeWidth)
    expect(long[0].strokeWidth).toBeLessThan(long[long.length - 1].strokeWidth)
  })

  it('使用固定默认线宽常量', () => {
    const segs = progressivePathSegments([0, 0, 50, 50])
    expect(segs[0].strokeWidth).toBeGreaterThanOrEqual(READING_PATH_WIDTH.min)
    expect(segs[segs.length - 1].strokeWidth).toBeLessThanOrEqual(READING_PATH_WIDTH.max + 0.01)
  })
})

describe('polylineLength', () => {
  it('折线总长度', () => {
    expect(polylineLength([0, 0, 3, 4])).toBe(5)
    expect(polylineLength([0, 0, 10, 0, 10, 10])).toBe(20)
  })
})

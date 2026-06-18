import { describe, expect, it } from 'vitest'
import { reorderByMove, denseRerank, maxRank, compactRanksAfterRemove, assignRankAt } from './readingOrder'
import type { Element } from '@/types/models'

/** 构造测试元素：id 列表与初始 rank 对应（a=1,b=2,…）。 */
function els(ids: string[]): Element[] {
  return ids.map((id, i) => ({
    id,
    pageId: 'p',
    docId: 'd',
    pageIdx: 0,
    bbox: [0, 0, 0, 0],
    type: 'text',
    rank: i + 1,
    titleLevel: null,
    createdAt: '',
    updatedAt: '',
  }))
}

function ranks(changes: Map<string, number>): Record<string, number> {
  return Object.fromEntries(changes)
}

/**
 * 语义：数组 splice-move + 区间内 rank 重分配（区间外 rank 不变）。
 */
describe('reorderByMove', () => {
  it('把 a 拖到 c 处：a 取第 3 位 → b,c,a,d', () => {
    const items = els(['a', 'b', 'c', 'd'])
    const changes = reorderByMove(items, 'a', 'c')
    expect(ranks(changes)).toEqual({ a: 3, b: 1, c: 2 }) // d 不变
  })

  it('拖动后整体仍是稠密 1..N（合并 diff 校验）', () => {
    const items = els(['a', 'b', 'c', 'd'])
    const changes = reorderByMove(items, 'a', 'c')
    const merged: Record<string, number> = { a: 1, b: 2, c: 3, d: 4 }
    for (const [id, r] of changes) merged[id] = r
    expect(Object.values(merged).sort((x, y) => x - y)).toEqual([1, 2, 3, 4])
  })

  it('拖到末尾（a 拖到 d）', () => {
    const items = els(['a', 'b', 'c', 'd'])
    // a 抽出后 [b,c,d]，插入到末尾 → [b,c,d,a]
    const changes = reorderByMove(items, 'a', 'd')
    expect(ranks(changes)).toEqual({ a: 4, b: 1, c: 2, d: 3 })
  })

  it('向上拖（d 拖到 a 处）：d 取第 1 位 → d,a,b,c', () => {
    const items = els(['a', 'b', 'c', 'd'])
    const changes = reorderByMove(items, 'd', 'a')
    expect(ranks(changes)).toEqual({ d: 1, a: 2, b: 3, c: 4 })
  })

  it('拖到自身：无变化（空 Map，不产生历史）', () => {
    const items = els(['a', 'b', 'c'])
    const changes = reorderByMove(items, 'a', 'a')
    expect(changes.size).toBe(0)
  })

  it('交换 a,b 时 c,d,e 的 rank 与相对顺序均不变', () => {
    const items = els(['a', 'b', 'c', 'd', 'e'])
    const changes = reorderByMove(items, 'a', 'b')
    expect(ranks(changes)).toEqual({ a: 2, b: 1 })
    expect(changes.has('c')).toBe(false)
    expect(changes.has('d')).toBe(false)
    expect(changes.has('e')).toBe(false)
  })

  it('a 拖到 c 时仅 a,b,c 区间内重排，d,e rank 不变', () => {
    const items = els(['a', 'b', 'c', 'd', 'e'])
    const changes = reorderByMove(items, 'a', 'c')
    expect(ranks(changes)).toEqual({ a: 3, b: 1, c: 2 })
    expect(changes.has('d')).toBe(false)
    expect(changes.has('e')).toBe(false)
  })

  it('rank=null 的元素被排除，不影响操作', () => {
    const items = els(['a', 'b', 'c'])
    items.push({ ...items[0], id: 'x', rank: null }) // x 未排序
    const changes = reorderByMove(items, 'a', 'c')
    expect(changes.has('x')).toBe(false)
    expect(ranks(changes)).toEqual({ a: 3, b: 1, c: 2 })
  })
})

describe('denseRerank', () => {
  it('顺序赋 1..N', () => {
    expect(ranks(denseRerank(['d', 'a', 'c']))).toEqual({ d: 1, a: 2, c: 3 })
  })
})

describe('assignRankAt', () => {
  it('未排序元素插入到指定位', () => {
    const items = els(['a', 'b', 'c'])
    items[2].rank = null
    const changes = assignRankAt(items, 'c', 2)
    expect(ranks(changes)).toEqual({ b: 3, c: 2 })
  })

  it('已排序元素移到指定位（与拖拽同语义）', () => {
    const items = els(['a', 'b', 'c', 'd'])
    const changes = assignRankAt(items, 'd', 2)
    expect(ranks(changes)).toEqual({ b: 3, c: 4, d: 2 })
    expect(changes.has('a')).toBe(false)
  })

  it('交换 a,b 的数值设位与拖拽一致', () => {
    const items = els(['a', 'b', 'c', 'd', 'e'])
    const changes = assignRankAt(items, 'a', 2)
    expect(ranks(changes)).toEqual({ a: 2, b: 1 })
    expect(changes.has('c')).toBe(false)
  })
})

describe('compactRanksAfterRemove', () => {
  it('移除 rank=2 后，更大 rank 各减 1', () => {
    const items = els(['a', 'b', 'c', 'd'])
    const changes = compactRanksAfterRemove(items, 2)
    expect(ranks(changes)).toEqual({ c: 2, d: 3 })
  })
})

describe('maxRank', () => {
  it('返回最大 rank，全 null 时为 0', () => {
    expect(maxRank(els(['a', 'b', 'c']))).toBe(3)
    expect(
      maxRank([
        { id: 'x', rank: null } as Element,
        { id: 'y', rank: null } as Element,
      ]),
    ).toBe(0)
  })
})

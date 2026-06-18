import type { Element } from '@/types/models'

/**
 * 阅读顺序重排算法（核心且单测覆盖）。
 *
 * 语义：数组 splice-move + **区间内** rank 重分配。
 * - 把 `dragId` 从其当前位置抽出，插入到 `targetId` 的位置；
 * - 仅对 [min(from,to), max(from,to)] 区间内的元素重新分配 rank；
 * - 区间外元素的 rank **保持不变**；区间内使用原区间占用的 rank 值集合（保持连续）。
 *
 * 返回「受影响元素 id → 新 rank」的 Map（仅含发生变化的）。
 */
export function reorderByMove(
  elements: Element[],
  dragId: string,
  targetId: string,
): Map<string, number> {
  if (dragId === targetId) return new Map()

  const ranked = elements.filter((e) => e.rank != null).sort((a, b) => a.rank! - b.rank!)
  const from = ranked.findIndex((e) => e.id === dragId)
  const to = ranked.findIndex((e) => e.id === targetId)
  if (from === -1 || to === -1) return new Map()

  const minIdx = Math.min(from, to)
  const maxIdx = Math.max(from, to)
  const slotRanks = ranked.slice(minIdx, maxIdx + 1).map((e) => e.rank!)

  const [moved] = ranked.splice(from, 1)
  ranked.splice(to, 0, moved)

  const changes = new Map<string, number>()
  for (let i = minIdx; i <= maxIdx; i++) {
    const newRank = slotRanks[i - minIdx]
    if (ranked[i].rank !== newRank) changes.set(ranked[i].id, newRank)
  }
  return changes
}

/**
 * 阅读顺序交换算法（替换模式）。
 *
 * 语义：交换两个元素的位置，其他元素保持不变。
 * - 交换 `dragId` 和 `targetId` 的 rank 值；
 * - 其他所有元素的 rank **保持不变**；
 * - 只对两个已排序的元素进行交换。
 *
 * 返回「受影响元素 id → 新 rank」的 Map（仅含发生变化的）。
 */
export function reorderBySwap(
  elements: Element[],
  dragId: string,
  targetId: string,
): Map<string, number> {
  if (dragId === targetId) return new Map()

  const dragEl = elements.find((e) => e.id === dragId)
  const targetEl = elements.find((e) => e.id === targetId)
  if (!dragEl || !targetEl) return new Map()

  const changes = new Map<string, number>()

  // 只对两个都已排序的元素进行交换
  if (dragEl.rank == null || targetEl.rank == null) {
    console.warn('[阅读顺序] 交换需要两个元素都已排序', {
      dragId,
      dragRank: dragEl.rank,
      targetId,
      targetRank: targetEl.rank
    })
    return new Map()
  }

  // 直接交换rank值
  const dragRank = dragEl.rank!
  const targetRank = targetEl.rank!

  console.log('[阅读顺序] 交换序号', {
    dragId,
    targetId,
    原drag序号: dragRank,
    原target序号: targetRank,
    新drag序号: targetRank,
    新target序号: dragRank
  })

  changes.set(dragId, targetRank)
  changes.set(targetId, dragRank)

  return changes
}

/**
 * 把已排序列表重新赋稠密 1..N（用于 auto-assign 全量赋值）。
 * 返回 id → rank 的完整 Map。
 */
export function denseRerank(orderedIds: string[]): Map<string, number> {
  const m = new Map<string, number>()
  orderedIds.forEach((id, i) => m.set(id, i + 1))
  return m
}

/**
 * 将元素设到指定阅读顺序位（1 基）。
 * 与拖拽共用 reorderByMove：仅 [from,to] 区间内重排，区间外 rank 不变。
 */
export function assignRankAt(
  elements: Element[],
  id: string,
  targetRank: number,
): Map<string, number> {
  const el = elements.find((e) => e.id === id)
  if (!el) return new Map()

  const ranked = elements
    .filter((e) => e.rank != null)
    .sort((a, b) => a.rank! - b.rank!)

  if (el.rank == null) {
    const pos = Math.max(1, Math.min(Math.round(targetRank), ranked.length + 1))
    if (pos > ranked.length) {
      return new Map([[id, ranked.length + 1]])
    }
    const targetEl = ranked[pos - 1]
    const withNew = [
      ...elements.filter((e) => e.id !== id),
      { ...el, rank: maxRank(elements) + 1 },
    ]
    return reorderByMove(withNew, id, targetEl.id)
  }

  const pos = Math.max(1, Math.min(Math.round(targetRank), ranked.length))
  const targetEl = ranked.find((e) => e.rank === pos) ?? ranked[pos - 1]
  if (!targetEl || targetEl.id === id) return new Map()
  return reorderByMove(elements, id, targetEl.id)
}

/** 移除某 rank 后，把更大 rank 的元素各减 1，保持 1..N 连续。 */
export function compactRanksAfterRemove(
  elements: Element[],
  removedRank: number,
): Map<string, number> {
  const changes = new Map<string, number>()
  for (const el of elements) {
    if (el.rank != null && el.rank > removedRank) {
      changes.set(el.id, el.rank - 1)
    }
  }
  return changes
}

/** 当前最大 rank；无已排序元素时返回 0。 */
export function maxRank(elements: Element[]): number {
  let m = 0
  for (const e of elements) if (e.rank != null && e.rank > m) m = e.rank
  return m
}

/** 已排序元素是否稠密连续 1..N。 */
export function isDenseRanks(elements: Element[]): boolean {
  const ranks = elements
    .filter((e) => e.rank != null)
    .map((e) => e.rank!)
    .sort((a, b) => a - b)
  if (ranks.length === 0) return true
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return false
  }
  return true
}

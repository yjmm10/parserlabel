import type { Element } from '@/types/models'
import { bboxHeight } from './geometry'

/**
 * 根据 bbox 高度启发式推断标题层级。
 * levelValues：项目配置的层级值列表（升序）；越高 bbox 映射到越小 level 值。
 */
export function inferTitleLevels(
  elements: Element[],
  levelValues: number[] = [1, 2, 3, 4],
): Map<string, number> {
  const titles = elements.filter((e) => e.type === 'title')
  if (titles.length === 0 || levelValues.length === 0) return new Map()

  const sorted = [...levelValues].sort((a, b) => a - b)
  const maxH = Math.max(...titles.map((e) => bboxHeight(e.bbox)), 1)
  const changes = new Map<string, number>()

  for (const el of titles) {
    const ratio = bboxHeight(el.bbox) / maxH
    const bucket = Math.min(
      sorted.length - 1,
      Math.floor((1 - ratio) * sorted.length),
    )
    const level = sorted[sorted.length - 1 - bucket]
    if (el.titleLevel !== level) changes.set(el.id, level)
  }
  return changes
}

import { describe, expect, it } from 'vitest'
import { moveArrayItem } from '@/composables/useTableRowReorder'

describe('moveArrayItem', () => {
  it('moves item forward', () => {
    const arr = ['a', 'b', 'c']
    moveArrayItem(arr, 0, 2)
    expect(arr).toEqual(['b', 'c', 'a'])
  })

  it('moves item backward', () => {
    const arr = ['a', 'b', 'c']
    moveArrayItem(arr, 2, 0)
    expect(arr).toEqual(['c', 'a', 'b'])
  })

  it('no-op for same index or out of range', () => {
    const arr = ['a', 'b']
    moveArrayItem(arr, 1, 1)
    moveArrayItem(arr, -1, 0)
    moveArrayItem(arr, 0, 5)
    expect(arr).toEqual(['a', 'b'])
  })
})

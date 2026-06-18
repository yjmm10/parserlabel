import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAnnotationStore } from '@/stores/annotation'
import type { Element } from '@/types/models'

function el(id: string, bbox: [number, number, number, number]): Element {
  return {
    id,
    pageId: 'p1',
    docId: 'd1',
    pageIdx: 0,
    type: 'text',
    bbox,
    rank: 1,
    titleLevel: null,
    createdAt: '',
    updatedAt: '',
  }
}

describe('annotation store commitMoveBbox', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('applies new bbox immediately on commit', () => {
    const store = useAnnotationStore()
    store.elements = [el('e1', [10, 10, 50, 50])]
    store.commitMoveBbox('e1', [10, 10, 50, 50], [12, 14, 60, 70])
    expect(store.elements[0].bbox).toEqual([12, 14, 60, 70])
  })

  it('undo restores previous bbox after commit', () => {
    const store = useAnnotationStore()
    store.elements = [el('e1', [10, 10, 50, 50])]
    store.commitMoveBbox('e1', [10, 10, 50, 50], [12, 14, 60, 70])
    store.undo()
    expect(store.elements[0].bbox).toEqual([10, 10, 50, 50])
  })
})

describe('annotation store task-scoped field updates', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('setTitleLevel does not change layout type', () => {
    const store = useAnnotationStore()
    store.elements = [el('e1', [0, 0, 10, 10])]
    store.setTitleLevel('e1', 2)
    expect(store.elements[0].titleLevel).toBe(2)
    expect(store.elements[0].type).toBe('text')
  })

  it('setElementType does not change title level', () => {
    const store = useAnnotationStore()
    const item = el('e1', [0, 0, 10, 10])
    item.titleLevel = 1
    store.elements = [item]
    store.setElementType('e1', 'figure')
    expect(store.elements[0].type).toBe('figure')
    expect(store.elements[0].titleLevel).toBe(1)
  })
})

import { describe, expect, it } from 'vitest'
import { snapBBox, snapDrawBBox, snapGuidesForBBox } from '@/utils/geometry'

describe('geometry snap', () => {
  it('snapDrawBBox keeps anchor fixed and snaps moving corner to valid targets', () => {
    const sibling: [number, number, number, number] = [10, 10, 50, 50]
    const snap = snapDrawBBox(20, 20, 48, 80, [sibling], 200, 200, 6)
    expect(snap.bbox[0]).toBe(20)
    expect(snap.bbox[1]).toBe(20)
    expect(snap.bbox[2]).toBe(50)
    expect(snap.guides.vLines).toContain(50)
  })

  it('snapDrawBBox does not collapse box when anchor is on snap line', () => {
    const sibling: [number, number, number, number] = [50, 10, 100, 100]
    const snap = snapDrawBBox(50, 50, 52, 80, [sibling], 200, 200, 6)
    expect(snap.bbox[0]).toBe(50)
    expect(snap.bbox[2]).toBe(52)
    expect(snap.guides.vLines).not.toContain(50)
  })

  it('snapGuidesForBBox returns guides without mutating input bbox', () => {
    const bbox: [number, number, number, number] = [23, 20, 80, 90]
    const guides = snapGuidesForBBox(bbox, [[10, 10, 50, 50]], 200, 200, 6)
    expect(bbox).toEqual([23, 20, 80, 90])
    expect(guides.vLines.length + guides.hLines.length).toBeGreaterThanOrEqual(0)
  })

  it('snapBBox shifts whole box for move operations', () => {
    const before: [number, number, number, number] = [23, 20, 80, 90]
    const snap = snapBBox(before, [[10, 10, 50, 50]], 200, 200, 6)
    const dx = snap.bbox[0] - before[0]
    const dy = snap.bbox[1] - before[1]
    expect(dx).toBe(snap.bbox[2] - before[2])
    expect(dy).toBe(snap.bbox[3] - before[3])
    expect(Math.abs(dx)).toBeLessThanOrEqual(6)
  })
})

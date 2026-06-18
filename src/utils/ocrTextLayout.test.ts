import { describe, expect, it } from 'vitest'
import { fitTextInBBox } from './ocrTextLayout'

describe('fitTextInBBox', () => {
  it('returns min size for empty text', () => {
    expect(fitTextInBBox('', 100, 50)).toBe(4)
  })

  it('returns min size when box is too small', () => {
    expect(fitTextInBBox('text', 0, 0)).toBe(4)
  })
})

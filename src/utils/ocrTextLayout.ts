export interface FitTextInBBoxOptions {
  maxFontSize?: number
  minFontSize?: number
  padding?: number
  lineHeight?: number
  fontFamily?: string
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const ch of paragraph) {
      const test = line + ch
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line)
        line = ch
      } else {
        line = test
      }
    }
    if (line) lines.push(line)
  }
  return lines.length ? lines : ['']
}

function wrappedTextHeight(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontSize: number,
  lineHeight: number,
  fontFamily: string,
): number {
  ctx.font = `${fontSize}px ${fontFamily}`
  const lines = wrapLines(ctx, text, maxWidth)
  return lines.length * fontSize * lineHeight
}

let measureCtx: CanvasRenderingContext2D | null = null

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null
  if (!measureCtx) {
    const canvas = document.createElement('canvas')
    measureCtx = canvas.getContext('2d')
  }
  return measureCtx
}

/**
 * 在 bbox 内自适应字号，使换行后文本完整落入框内。
 */
export function fitTextInBBox(
  text: string,
  boxWidth: number,
  boxHeight: number,
  options: FitTextInBBoxOptions = {},
): number {
  const pad = options.padding ?? 4
  const w = Math.max(1, boxWidth - pad)
  const h = Math.max(1, boxHeight - pad)
  const minFs = options.minFontSize ?? 4
  if (!text.trim() || w <= 0 || h <= 0) return minFs

  const maxFs = Math.min(options.maxFontSize ?? 14, h)
  const lineHeight = options.lineHeight ?? 1.12
  const fontFamily = options.fontFamily?.trim() || 'sans-serif'
  const ctx = getMeasureCtx()
  if (!ctx) return minFs

  for (let fs = maxFs; fs >= minFs; fs -= 0.5) {
    if (wrappedTextHeight(ctx, text, w, fs, lineHeight, fontFamily) <= h) return fs
  }
  return minFs
}

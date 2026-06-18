import * as pdfjsLib from 'pdfjs-dist'
// Vite 以 ?url 把 worker 文件作为 URL 字符串导入。
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { pageImageKey, putImageBlob, putPdfBlob } from '@/db/dexie'
import { createDocument, createPage } from '@/utils/id'
import type { Document, Page } from '@/types/models'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

export type PdfDocument = pdfjsLib.PDFDocumentProxy

/** 载入 PDF（arrayBuffer）。 */
export async function loadPdf(data: ArrayBuffer): Promise<PdfDocument> {
  return pdfjsLib.getDocument({ data }).promise
}

/** 渲染单页到 PNG Blob；返回 blob 与 PDF-point 尺寸。 */
export async function renderPdfPage(
  pdf: PdfDocument,
  pageIdx: number,
  scale: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const page = await pdf.getPage(pageIdx + 1) // pdfjs 页码 1 基
  const baseViewport = page.getViewport({ scale: 1 }) // PDF point 尺寸
  const renderViewport = page.getViewport({ scale })

  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(renderViewport.width)
  canvas.height = Math.ceil(renderViewport.height)
  const ctx = canvas.getContext('2d')!
  // pdfjs v4 需要白色背景（默认透明）。
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  await page.render({ canvasContext: ctx, viewport: renderViewport }).promise

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('toBlob 失败'))),
      'image/png',
    )
  })
  return { blob, width: baseViewport.width, height: baseViewport.height }
}

export interface IngestResult {
  document: Document
  pages: Page[]
}

export interface IngestOptions {
  projectId: string
  /** 渲染缩放，默认 2。 */
  scale?: number
  /** 进度回调 (currentPage, totalPages)。 */
  onProgress?: (current: number, total: number) => void
}

/**
 * 把一份 PDF 文件导入：渲染每页为 PNG（缓存入 IndexedDB），
 * 生成 Document + Page[]（页尺寸为 PDF point，对齐 MinerU page_size）。
 */
export async function ingestPdf(file: File, opts: IngestOptions): Promise<IngestResult> {
  const scale = opts.scale ?? 2
  const buf = await file.arrayBuffer()
  const pdf = await loadPdf(buf)

  // 先建 Document 拿到 docId，再按页渲染。
  const document = createDocument({
    projectId: opts.projectId,
    name: file.name.replace(/\.pdf$/i, ''),
    renderScale: scale,
    pageCount: pdf.numPages,
  })

  // 保留原始 PDF（便于后续阶段重新渲染或服务端解析）。
  await putPdfBlob(document.id, new Blob([buf], { type: 'application/pdf' }))

  const pages: Page[] = []
  for (let i = 0; i < pdf.numPages; i++) {
    opts.onProgress?.(i + 1, pdf.numPages)
    const { blob, width, height } = await renderPdfPage(pdf, i, scale)
    const imageBlobKey = pageImageKey(document.id, i, scale)
    await putImageBlob(imageBlobKey, blob)
    pages.push(createPage({ docId: document.id, pageIdx: i, width, height, imageBlobKey }))
  }

  return { document, pages }
}

/** 取某页缓存位图（若已渲染则命中，否则需调用 renderPdfPage）。 */
export async function getPageImageBlob(docId: string, pageIdx: number, scale: number) {
  const key = pageImageKey(docId, pageIdx, scale)
  const { getImageBlob } = await import('@/db/dexie')
  return getImageBlob(key)
}

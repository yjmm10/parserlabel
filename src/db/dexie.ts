import Dexie, { type Table } from 'dexie'
import type { Document, Page, PageAnnotation, Project } from '@/types/models'

/** 缓存的页面位图 / 原始 PDF（key-value，值为 Blob）。 */
export interface BlobRecord {
  key: string
  blob: Blob
}

/**
 * IndexedDB schema（Phase 1 本地持久化）。
 * 字段沿用 models.ts；Phase 2 后端接入后，Dexie 可退化为离线缓存。
 */
export class ParserLabelDB extends Dexie {
  projects!: Table<Project, string>
  documents!: Table<Document, string>
  pages!: Table<Page, string>
  pageAnnotations!: Table<PageAnnotation, string>
  pageImages!: Table<BlobRecord, string>
  pdfFiles!: Table<BlobRecord, string>

  constructor() {
    super('parserlabel')
    this.version(1).stores({
      projects: 'id, name, updatedAt',
      documents: 'id, projectId, name, updatedAt',
      // [docId+pageIdx] 复合索引：按文档取页时可排序。
      pages: 'id, docId, pageIdx, [docId+pageIdx]',
      pageAnnotations: 'pageId, updatedAt',
      pageImages: 'key',
      pdfFiles: 'key',
    })
  }
}

export const db = new ParserLabelDB()

// ---- blob 便捷存取 -------------------------------------------------------

/** 页面位图缓存 key。包含 scale，scale 变化即重新渲染。 */
export function pageImageKey(docId: string, pageIdx: number, scale: number): string {
  return `${docId}:${pageIdx}:s${scale}`
}

export async function putImageBlob(key: string, blob: Blob): Promise<void> {
  await db.pageImages.put({ key, blob })
}

export async function getImageBlob(key: string): Promise<Blob | undefined> {
  const rec = await db.pageImages.get(key)
  return rec?.blob
}

export async function putPdfBlob(key: string, blob: Blob): Promise<void> {
  await db.pdfFiles.put({ key, blob })
}

export async function getPdfBlob(key: string): Promise<Blob | undefined> {
  const rec = await db.pdfFiles.get(key)
  return rec?.blob
}

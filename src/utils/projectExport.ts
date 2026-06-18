import { db, getPdfBlob, putImageBlob, putPdfBlob, pageImageKey } from '@/db/dexie'
import { loadPdf, renderPdfPage } from '@/composables/usePdfRender'
import type { Document, Page, PageAnnotation, Project } from '@/types/models'
import { now } from '@/utils/id'

/** 导出包格式版本（与 SCHEMA_VERSION 独立）。 */
export const EXPORT_SCHEMA_VERSION = 1

export interface DocumentExportPayload {
  document: Document
  pages: Page[]
  annotations: PageAnnotation[]
  /** PDF 文件 base64（完整备份时包含）。 */
  pdfBase64?: string
}

export interface ProjectExportBundle {
  exportSchemaVersion: number
  exportedAt: string
  project: Project
  documents: DocumentExportPayload[]
}

export interface DocumentExportBundle {
  exportSchemaVersion: number
  exportedAt: string
  document: DocumentExportPayload
}

export interface DocumentsExportBundle {
  exportSchemaVersion: number
  exportedAt: string
  projectId: string
  documents: DocumentExportPayload[]
}

export function isDocumentsExportBundle(data: unknown): data is DocumentsExportBundle {
  if (!data || typeof data !== 'object') return false
  const o = data as Record<string, unknown>
  return o.exportSchemaVersion === EXPORT_SCHEMA_VERSION && Array.isArray(o.documents) && !('project' in o)
}

export function isProjectExportBundle(data: unknown): data is ProjectExportBundle {
  if (!data || typeof data !== 'object') return false
  const o = data as Record<string, unknown>
  return (
    o.exportSchemaVersion === EXPORT_SCHEMA_VERSION &&
    typeof o.project === 'object' &&
    Array.isArray(o.documents)
  )
}

export function isDocumentExportBundle(data: unknown): data is DocumentExportBundle {
  if (!data || typeof data !== 'object') return false
  const o = data as Record<string, unknown>
  return o.exportSchemaVersion === EXPORT_SCHEMA_VERSION && typeof o.document === 'object'
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result as string
      const idx = result.indexOf(',')
      resolve(idx >= 0 ? result.slice(idx + 1) : result)
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export function base64ToBlob(base64: string, mime = 'application/pdf'): Blob {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

export function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/** 从 Dexie 组装单份文档导出数据。 */
export async function buildDocumentExport(
  docId: string,
  includePdf = true,
): Promise<DocumentExportPayload> {
  const document = await db.documents.get(docId)
  if (!document) throw new Error('文档不存在')

  const pages = await db.pages.where('docId').equals(docId).sortBy('pageIdx')
  const pageIds = pages.map((p) => p.id)
  const annotations =
    pageIds.length > 0
      ? await db.pageAnnotations.where('pageId').anyOf(pageIds).toArray()
      : []

  const payload: DocumentExportPayload = { document, pages, annotations }

  if (includePdf) {
    const pdfBlob = await getPdfBlob(docId)
    if (pdfBlob) payload.pdfBase64 = await blobToBase64(pdfBlob)
  }

  return payload
}

/** 从 Dexie 组装整个项目导出包。 */
export async function buildProjectExport(
  projectId: string,
  includePdf = true,
): Promise<ProjectExportBundle> {
  const project = await db.projects.get(projectId)
  if (!project) throw new Error('项目不存在')

  const docs = await db.documents.where('projectId').equals(projectId).toArray()
  const documents: DocumentExportPayload[] = []
  for (const d of docs) {
    documents.push(await buildDocumentExport(d.id, includePdf))
  }

  return {
    exportSchemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: now(),
    project: { ...project, updatedAt: now() },
    documents,
  }
}

/** 导入后从 PDF 重新渲染页面位图。 */
export async function restorePageImages(doc: Document): Promise<void> {
  const pdfBlob = await getPdfBlob(doc.id)
  if (!pdfBlob) return

  const pdf = await loadPdf(await pdfBlob.arrayBuffer())
  const pages = await db.pages.where('docId').equals(doc.id).sortBy('pageIdx')

  for (const pg of pages) {
    const key = pageImageKey(doc.id, pg.pageIdx, doc.renderScale)
    const { blob, width, height } = await renderPdfPage(pdf, pg.pageIdx, doc.renderScale)
    await putImageBlob(key, blob)
    await db.pages.put({ ...pg, width, height, imageBlobKey: key })
  }
}

/** 写入单份文档到 Dexie（覆盖同 id）。 */
export async function importDocumentPayload(
  payload: DocumentExportPayload,
  options?: { restoreImages?: boolean },
): Promise<void> {
  const { document, pages, annotations, pdfBase64 } = payload

  await db.documents.put(document)

  if (pdfBase64) {
    await putPdfBlob(document.id, base64ToBlob(pdfBase64))
  }

  if (pages.length) await db.pages.bulkPut(pages)
  if (annotations.length) await db.pageAnnotations.bulkPut(annotations)

  if (options?.restoreImages !== false && pdfBase64) {
    await restorePageImages(document)
  }
}

/** 导入整个项目包。 */
export async function importProjectBundle(bundle: ProjectExportBundle): Promise<void> {
  if (bundle.exportSchemaVersion !== EXPORT_SCHEMA_VERSION) {
    throw new Error(`不支持的导出格式版本：${bundle.exportSchemaVersion}`)
  }

  await db.projects.put(bundle.project)

  for (const docPayload of bundle.documents) {
    await importDocumentPayload(docPayload)
  }
}

/** 导入单文档包。 */
export async function importDocumentBundle(bundle: DocumentExportBundle): Promise<void> {
  if (bundle.exportSchemaVersion !== EXPORT_SCHEMA_VERSION) {
    throw new Error(`不支持的导出格式版本：${bundle.exportSchemaVersion}`)
  }
  await importDocumentPayload(bundle.document)
}

/** 删除项目及其全部关联数据。 */
export async function deleteProjectCascade(projectId: string): Promise<void> {
  const docs = await db.documents.where('projectId').equals(projectId).toArray()
  for (const d of docs) {
    await deleteDocumentCascade(d.id)
  }
  await db.projects.delete(projectId)
}

/** 删除文档及其页、标注、缓存 blob。 */
export async function deleteDocumentCascade(docId: string): Promise<void> {
  const pages = await db.pages.where('docId').equals(docId).toArray()
  if (pages.length) {
    await db.pageAnnotations.where('pageId').anyOf(pages.map((p) => p.id)).delete()
  }
  await db.pages.where('docId').equals(docId).delete()
  await db.documents.delete(docId)
  await db.pdfFiles.delete(docId)
  for (const p of pages) {
    if (p.imageBlobKey) await db.pageImages.delete(p.imageBlobKey)
  }
}

/** 组装多文档导出包。 */
export async function buildDocumentsExport(
  docIds: string[],
  includePdf = true,
): Promise<DocumentsExportBundle> {
  const documents: DocumentExportPayload[] = []
  let projectId = ''
  for (const id of docIds) {
    const payload = await buildDocumentExport(id, includePdf)
    projectId = payload.document.projectId
    documents.push(payload)
  }
  return { exportSchemaVersion: EXPORT_SCHEMA_VERSION, exportedAt: now(), projectId, documents }
}

/** 触发浏览器下载多文档包。 */
export async function downloadDocumentsExport(docIds: string[], label: string): Promise<void> {
  const bundle = await buildDocumentsExport(docIds, true)
  const safe = label.replace(/[^\w一-龥.-]+/g, '_')
  downloadJsonFile(`${safe}-docs.parserlabel.json`, bundle)
}

/** 组装单页导出包。 */
export async function buildPageExport(
  pageId: string,
): Promise<{ exportSchemaVersion: number; exportedAt: string; pageId: string; annotation: PageAnnotation | null }> {
  const annotation = (await db.pageAnnotations.get(pageId)) ?? null
  return { exportSchemaVersion: EXPORT_SCHEMA_VERSION, exportedAt: now(), pageId, annotation }
}

/** 触发浏览器下载单页标注。 */
export async function downloadPageExport(
  docId: string,
  pageIdx: number,
  docName: string,
): Promise<void> {
  const page = await db.pages.where('[docId+pageIdx]').equals([docId, pageIdx]).first()
  if (!page) throw new Error('页面不存在')
  const bundle = await buildPageExport(page.id)
  const safe = docName.replace(/[^\w一-龥.-]+/g, '_')
  downloadJsonFile(`${safe}-p${pageIdx + 1}.parserlabel-page.json`, bundle)
}

/** 解析用户选择的 JSON 文件。 */
export async function parseImportFile(
  file: File,
): Promise<ProjectExportBundle | DocumentExportBundle | DocumentsExportBundle> {
  const text = await file.text()
  const data = JSON.parse(text) as unknown
  if (isProjectExportBundle(data)) return data
  if (isDocumentsExportBundle(data)) return data
  if (isDocumentExportBundle(data)) return data
  throw new Error('无法识别的导出文件格式')
}

/** 导入多文档包（文档归入其原 projectId 对应项目；项目不存在则创建占位）。 */
export async function importDocumentsBundle(bundle: DocumentsExportBundle): Promise<void> {
  if (bundle.exportSchemaVersion !== EXPORT_SCHEMA_VERSION) {
    throw new Error(`不支持的导出格式版本：${bundle.exportSchemaVersion}`)
  }
  const projectId = bundle.projectId
  const projExists = await db.projects.get(projectId)
  if (!projExists) {
    await db.projects.put({
      id: projectId,
      name: '导入的项目',
      createdAt: now(),
      updatedAt: now(),
    })
  }
  for (const payload of bundle.documents) {
    await importDocumentPayload(payload)
  }
}

/** 触发浏览器下载项目包。 */
export async function downloadProjectExport(projectId: string, projectName: string): Promise<void> {
  const bundle = await buildProjectExport(projectId, true)
  const safe = projectName.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_')
  downloadJsonFile(`${safe}.parserlabel.json`, bundle)
}

/** 触发浏览器下载单文档包。 */
export async function downloadDocumentExport(docId: string, docName: string): Promise<void> {
  const payload = await buildDocumentExport(docId, true)
  const bundle: DocumentExportBundle = {
    exportSchemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: now(),
    document: payload,
  }
  const safe = docName.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_')
  downloadJsonFile(`${safe}.parserlabel.json`, bundle)
}

import { defineStore } from 'pinia'
import { ref } from 'vue'
import { db, pageImageKey } from '@/db/dexie'
import type { Document, DocumentMeta, Page } from '@/types/models'
import { now, genId } from '@/utils/id'

/** 文档与页面管理（Phase 1 直接读写 Dexie）。 */
export const useDocumentStore = defineStore('document', () => {
  const documents = ref<Document[]>([])
  const currentProjectId = ref<string | null>(null)
  const loading = ref(false)

  async function loadForProject(projectId: string) {
    loading.value = true
    currentProjectId.value = projectId
    try {
      documents.value = await db.documents.where('projectId').equals(projectId).toArray()
      documents.value.sort((a, b) => a.name.localeCompare(b.name))
    } finally {
      loading.value = false
    }
  }

  async function add(doc: Document) {
    await db.documents.put(doc)
    if (currentProjectId.value === doc.projectId) {
      await loadForProject(doc.projectId)
    }
  }

  async function get(docId: string): Promise<Document | undefined> {
    return db.documents.get(docId)
  }

  async function rename(docId: string, name: string) {
    const doc = await db.documents.get(docId)
    if (!doc) return
    doc.name = name
    doc.updatedAt = now()
    await db.documents.put(doc)
    if (currentProjectId.value === doc.projectId) await loadForProject(doc.projectId)
  }

  async function bulkRemove(ids: string[]) {
    if (!ids.length) return
    for (const id of ids) {
      const pages = await db.pages.where('docId').equals(id).toArray()
      if (pages.length) {
        await db.pageAnnotations.where('pageId').anyOf(pages.map((p) => p.id)).delete()
        await db.pages.where('docId').equals(id).delete()
      }
    }
    await db.documents.bulkDelete(ids)
    if (currentProjectId.value) await loadForProject(currentProjectId.value)
  }

  async function bulkSetStatus(ids: string[], status: Document['status']) {
    if (!ids.length) return
    const docs = (await db.documents.bulkGet(ids)).filter((d): d is Document => !!d)
    const ts = now()
    await db.documents.bulkPut(
      docs.map((d) => ({ ...d, status, updatedAt: ts })),
    )
    if (currentProjectId.value) await loadForProject(currentProjectId.value)
  }

  /** 复制文档（含页/标注/缓存图/PDF），返回新文档 id。 */
  async function duplicate(docId: string): Promise<string | null> {
    const src = await db.documents.get(docId)
    if (!src) return null
    const newDocId = genId('doc')
    const ts = now()
    await db.documents.put({
      ...src,
      id: newDocId,
      name: `${src.name} 副本`,
      status: 'pending',
      createdAt: ts,
      updatedAt: ts,
    })
    const pages = await db.pages.where('docId').equals(docId).toArray()
    const idMap = new Map<string, string>()
    for (const pg of pages) {
      const newPageId = genId('pg')
      idMap.set(pg.id, newPageId)
      let newImageKey: string | undefined
      if (pg.imageBlobKey) {
        const rec = await db.pageImages.get(pg.imageBlobKey)
        if (rec) {
          newImageKey = pageImageKey(newDocId, pg.pageIdx, src.renderScale)
          await db.pageImages.put({ key: newImageKey, blob: rec.blob })
        }
      }
      await db.pages.put({ ...pg, id: newPageId, docId: newDocId, imageBlobKey: newImageKey })
    }
    for (const pg of pages) {
      const ann = await db.pageAnnotations.get(pg.id)
      if (ann) await db.pageAnnotations.put({ ...ann, pageId: idMap.get(pg.id)! })
    }
    const pdfRec = await db.pdfFiles.get(docId)
    if (pdfRec) await db.pdfFiles.put({ key: newDocId, blob: pdfRec.blob })
    if (currentProjectId.value === src.projectId) await loadForProject(src.projectId)
    return newDocId
  }

  /** 移动文档到另一项目。 */
  async function moveTo(docId: string, targetProjectId: string) {
    const doc = await db.documents.get(docId)
    if (!doc || doc.projectId === targetProjectId) return
    doc.projectId = targetProjectId
    doc.updatedAt = now()
    await db.documents.put(doc)
    if (currentProjectId.value) await loadForProject(currentProjectId.value)
  }

  async function updateMeta(docId: string, meta: Partial<DocumentMeta>) {
    const doc = await db.documents.get(docId)
    if (!doc) return
    doc.meta = { ...doc.meta, ...meta }
    doc.updatedAt = now()
    await db.documents.put(doc)
    if (currentProjectId.value === doc.projectId) {
      await loadForProject(doc.projectId)
    }
  }

  async function updateStatus(docId: string, status: Document['status']) {
    const doc = await db.documents.get(docId)
    if (!doc) return
    doc.status = status
    doc.updatedAt = now()
    await db.documents.put(doc)
  }

  /** 删除文档及其所有页 / 页标注 / 缓存图。 */
  async function remove(docId: string) {
    const pages = await db.pages.where('docId').equals(docId).toArray()
    await db.pageAnnotations.where('pageId').anyOf(pages.map((p) => p.id)).delete()
    await db.pages.where('docId').equals(docId).delete()
    await db.documents.delete(docId)
    if (currentProjectId.value) await loadForProject(currentProjectId.value)
  }

  async function getPages(docId: string): Promise<Page[]> {
    const pages = await db.pages.where('docId').equals(docId).toArray()
    pages.sort((a, b) => a.pageIdx - b.pageIdx)
    return pages
  }

  async function putPages(pages: Page[]) {
    await db.pages.bulkPut(pages)
  }

  async function getPage(docId: string, pageIdx: number): Promise<Page | undefined> {
    const pages = await db.pages
      .where('[docId+pageIdx]')
      .equals([docId, pageIdx])
      .first()
    return pages
  }

  return {
    documents,
    currentProjectId,
    loading,
    loadForProject,
    add,
    get,
    rename,
    bulkRemove,
    bulkSetStatus,
    duplicate,
    moveTo,
    updateMeta,
    updateStatus,
    remove,
    getPages,
    putPages,
    getPage,
  }
})

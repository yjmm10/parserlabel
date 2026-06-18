import { ref } from 'vue'
import { db } from '@/db/dexie'

export interface DocProgress {
  pages: number
  annotated: number
  elements: number
}
export interface ProjectStats {
  docCount: number
  totalPages: number
  annotatedPages: number
  elementCount: number
  progress: number // 0..1
  docs: Record<string, DocProgress>
}

const EMPTY: ProjectStats = {
  docCount: 0,
  totalPages: 0,
  annotatedPages: 0,
  elementCount: 0,
  progress: 0,
  docs: {},
}

/** 聚合项目统计与各文档进度（从 Dexie 一次性查询）。 */
export function useProjectStats() {
  const stats = ref<ProjectStats>(EMPTY)
  const loading = ref(false)

  async function load(projectId: string | null) {
    if (!projectId) {
      stats.value = EMPTY
      return
    }
    loading.value = true
    try {
      const docs = await db.documents.where('projectId').equals(projectId).toArray()
      const docIds = docs.map((d) => d.id)
      const pages = docIds.length
        ? await db.pages.where('docId').anyOf(docIds).toArray()
        : []
      const pageIds = pages.map((p) => p.id)
      const anns = pageIds.length
        ? await db.pageAnnotations.where('pageId').anyOf(pageIds).toArray()
        : []

      const docsMap: Record<string, DocProgress> = {}
      for (const d of docIds) docsMap[d] = { pages: 0, annotated: 0, elements: 0 }
      const annByPage = new Map(anns.map((a) => [a.pageId, a]))
      for (const pg of pages) {
        const dp = docsMap[pg.docId]
        if (!dp) continue
        dp.pages += 1
        const ann = annByPage.get(pg.id)
        if (ann && ann.elements.length > 0) dp.annotated += 1
        dp.elements += ann?.elements.length ?? 0
      }

      const annotatedPages = anns.filter((a) => a.elements.length > 0).length
      const elementCount = anns.reduce((s, a) => s + a.elements.length, 0)
      stats.value = {
        docCount: docs.length,
        totalPages: pages.length,
        annotatedPages,
        elementCount,
        progress: pages.length ? annotatedPages / pages.length : 0,
        docs: docsMap,
      }
    } finally {
      loading.value = false
    }
  }

  return { stats, loading, load }
}

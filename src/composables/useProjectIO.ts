import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { useAnnotationStore } from '@/stores/annotation'
import { useProjectStore } from '@/stores/project'
import { useDocumentStore } from '@/stores/document'
import { db } from '@/db/dexie'
import { now } from '@/utils/id'
import {
  deleteDocumentCascade,
  deleteProjectCascade,
  downloadDocumentExport,
  downloadDocumentsExport,
  downloadProjectExport,
  importDocumentBundle,
  importDocumentsBundle,
  importProjectBundle,
  isDocumentExportBundle,
  isDocumentsExportBundle,
  isProjectExportBundle,
  parseImportFile,
  type DocumentExportBundle,
  type DocumentsExportBundle,
  type ProjectExportBundle,
} from '@/utils/projectExport'

/**
 * 项目/文档导出、导入与全量落盘。
 */
export function useProjectIO() {
  const exporting = ref(false)
  const importing = ref(false)

  async function touchProjectUpdated(projectId: string) {
    const p = await db.projects.get(projectId)
    if (p) {
      p.updatedAt = now()
      await db.projects.put(p)
    }
  }

  /** 导出前确保内存中的当前页已写入 Dexie。 */
  async function flushCurrentPageIfDirty() {
    const annotation = useAnnotationStore()
    if (annotation.dirty && annotation.page) {
      await annotation.saveCurrentPage()
    }
  }

  async function exportProject(projectId: string, projectName: string) {
    exporting.value = true
    try {
      await flushCurrentPageIfDirty()
      await touchProjectUpdated(projectId)
      await downloadProjectExport(projectId, projectName)
      ElMessage.success('项目已导出')
    } catch (e) {
      ElMessage.error(e instanceof Error ? e.message : '导出失败')
    } finally {
      exporting.value = false
    }
  }

  async function exportDocument(docId: string, docName: string) {
    exporting.value = true
    try {
      await flushCurrentPageIfDirty()
      await downloadDocumentExport(docId, docName)
      ElMessage.success('文档已导出')
    } catch (e) {
      ElMessage.error(e instanceof Error ? e.message : '导出失败')
    } finally {
      exporting.value = false
    }
  }

  async function exportDocuments(docIds: string[], label: string) {
    exporting.value = true
    try {
      await flushCurrentPageIfDirty()
      await downloadDocumentsExport(docIds, label)
      ElMessage.success(`已导出 ${docIds.length} 份文档`)
    } catch (e) {
      ElMessage.error(e instanceof Error ? e.message : '导出失败')
    } finally {
      exporting.value = false
    }
  }

  async function importFromFile(file: File, overwrite = false) {
    importing.value = true
    try {
      const data = await parseImportFile(file)

      if (isProjectExportBundle(data)) {
        await importProject(data, overwrite)
        return
      }
      if (isDocumentsExportBundle(data)) {
        await importDocuments(data, overwrite)
        return
      }
      if (isDocumentExportBundle(data)) {
        await importSingleDocument(data, overwrite)
        return
      }
      throw new Error('无法识别的文件')
    } catch (e) {
      ElMessage.error(e instanceof Error ? e.message : '导入失败')
    } finally {
      importing.value = false
    }
  }

  async function importDocuments(bundle: DocumentsExportBundle, overwrite: boolean) {
    const projectStore = useProjectStore()
    const documentStore = useDocumentStore()
    for (const payload of bundle.documents) {
      const existing = await db.documents.get(payload.document.id)
      if (existing && !overwrite) {
        throw new Error(`文档「${payload.document.name}」id 已存在，请勾选「覆盖导入」`)
      }
      if (existing && overwrite) {
        await deleteDocumentCascade(payload.document.id)
      }
    }
    await importDocumentsBundle(bundle)
    await projectStore.load()
    if (bundle.projectId) await documentStore.loadForProject(bundle.projectId)
    ElMessage.success(`已导入 ${bundle.documents.length} 份文档`)
  }

  async function importProject(bundle: ProjectExportBundle, overwrite: boolean) {
    const projectStore = useProjectStore()
    const documentStore = useDocumentStore()
    const existing = await db.projects.get(bundle.project.id)

    if (existing && !overwrite) {
      throw new Error('项目 id 已存在，请勾选「覆盖导入」或先删除原项目')
    }
    if (existing && overwrite) {
      await deleteProjectCascade(bundle.project.id)
    }

    await importProjectBundle(bundle)
    await projectStore.load()
    await documentStore.loadForProject(bundle.project.id)
    ElMessage.success(`已导入项目「${bundle.project.name}」`)
  }

  async function importSingleDocument(bundle: DocumentExportBundle, overwrite: boolean) {
    const documentStore = useDocumentStore()
    const doc = bundle.document.document
    const existing = await db.documents.get(doc.id)

    if (existing && !overwrite) {
      throw new Error('文档 id 已存在，请勾选「覆盖导入」')
    }
    if (existing && overwrite) {
      await deleteDocumentCascade(doc.id)
    }

    await importDocumentBundle(bundle)
    await documentStore.loadForProject(doc.projectId)
    ElMessage.success(`已导入文档「${doc.name}」`)
  }

  function pickImportFile(overwrite = false) {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (file) await importFromFile(file, overwrite)
    }
    input.click()
  }

  return {
    exporting,
    importing,
    exportProject,
    exportDocument,
    exportDocuments,
    pickImportFile,
    flushCurrentPageIfDirty,
  }
}

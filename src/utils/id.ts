import { nanoid } from 'nanoid'
import type { BBox, Document, Element, Page, Project } from '@/types/models'
import { SCHEMA_VERSION } from '@/types/models'
import { defaultProjectConfig } from '@/types/projectConfig'

/** 生成实体 id。 */
export const genId = (prefix = ''): string => (prefix ? `${prefix}_${nanoid(12)}` : nanoid(12))

/** 当前 ISO 时间戳。 */
export const now = (): string => new Date().toISOString()

const DEFAULT_BBOX: BBox = [0, 0, 0, 0]

/** 创建项目。 */
export function createProject(input: { name: string; description?: string }): Project {
  const ts = now()
  return {
    id: genId('prj'),
    name: input.name,
    description: input.description,
    config: defaultProjectConfig(),
    createdAt: ts,
    updatedAt: ts,
  }
}

/** 创建文档。 */
export function createDocument(input: {
  projectId: string
  name: string
  renderScale?: number
  pageCount: number
  pdfBlobKey?: string
}): Document {
  const ts = now()
  return {
    id: genId('doc'),
    projectId: input.projectId,
    name: input.name,
    renderScale: input.renderScale ?? 2,
    pageCount: input.pageCount,
    status: 'pending',
    meta: { columnMode: 'single', language: 'zh', category: 'paper' },
    pdfBlobKey: input.pdfBlobKey,
    createdAt: ts,
    updatedAt: ts,
  }
}

/** 创建页。 */
export function createPage(input: {
  docId: string
  pageIdx: number
  width: number
  height: number
  imageBlobKey?: string
}): Page {
  return {
    id: genId('pg'),
    docId: input.docId,
    pageIdx: input.pageIdx,
    width: input.width,
    height: input.height,
    imageBlobKey: input.imageBlobKey,
  }
}

/** 创建版面元素。 */
export function createElement(input: {
  pageId: string
  docId: string
  pageIdx: number
  bbox?: BBox
  type?: string
}): Element {
  const ts = now()
  return {
    id: genId('el'),
    pageId: input.pageId,
    docId: input.docId,
    pageIdx: input.pageIdx,
    bbox: input.bbox ?? DEFAULT_BBOX,
    type: input.type ?? 'unknown',
    rank: null,
    titleLevel: null,
    createdAt: ts,
    updatedAt: ts,
  }
}

export { SCHEMA_VERSION }

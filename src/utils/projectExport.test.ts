import { describe, expect, it } from 'vitest'
import {
  EXPORT_SCHEMA_VERSION,
  isDocumentExportBundle,
  isProjectExportBundle,
} from './projectExport'

describe('projectExport format', () => {
  it('识别项目导出包', () => {
    expect(
      isProjectExportBundle({
        exportSchemaVersion: EXPORT_SCHEMA_VERSION,
        exportedAt: 't',
        project: { id: 'p1' },
        documents: [],
      }),
    ).toBe(true)
  })

  it('识别单文档导出包', () => {
    expect(
      isDocumentExportBundle({
        exportSchemaVersion: EXPORT_SCHEMA_VERSION,
        exportedAt: 't',
        document: { document: { id: 'd1' }, pages: [], annotations: [] },
      }),
    ).toBe(true)
  })

  it('拒绝未知格式', () => {
    expect(isProjectExportBundle({ foo: 1 })).toBe(false)
    expect(isDocumentExportBundle({ foo: 1 })).toBe(false)
  })
})

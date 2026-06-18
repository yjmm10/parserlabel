import { defineStore } from 'pinia'
import { ref } from 'vue'
import { db } from '@/db/dexie'
import { now } from '@/utils/id'
import {
  defaultProjectConfig,
  layoutClassMeta,
  resolveDefaultLayoutClassId,
  resolveProjectConfig,
  tableCellClassMeta,
  titleLevelMeta,
  type ProjectConfig,
} from '@/types/projectConfig'

/** 当前项目的标注视觉配置（读写 Dexie projects.config）。 */
export const useProjectConfigStore = defineStore('projectConfig', () => {
  const projectId = ref<string | null>(null)
  const config = ref<ProjectConfig>(defaultProjectConfig())

  async function load(pid: string) {
    projectId.value = pid
    const project = await db.projects.get(pid)
    config.value = resolveProjectConfig(project?.config)
  }

  function reset() {
    projectId.value = null
    config.value = defaultProjectConfig()
  }

  async function save(next: ProjectConfig) {
    config.value = next
    if (!projectId.value) return
    const project = await db.projects.get(projectId.value)
    if (!project) return
    await db.projects.put({ ...project, config: next, updatedAt: now() })
  }

  async function patch(updater: (c: ProjectConfig) => ProjectConfig) {
    const next = resolveProjectConfig(updater(structuredClone(config.value)))
    config.value = next
    if (!projectId.value) return
    const project = await db.projects.get(projectId.value)
    if (!project) return
    await db.projects.put({ ...project, config: next, updatedAt: now() })
  }

  function classMeta(typeId: string) {
    return layoutClassMeta(config.value, typeId)
  }

  function defaultLayoutClassId() {
    return resolveDefaultLayoutClassId(
      config.value.layout.classes,
      config.value.layout.defaultClassId,
    )
  }

  function titleMeta(level: number) {
    return titleLevelMeta(config.value, level)
  }

  function tableCellMeta(typeId: string) {
    return tableCellClassMeta(config.value, typeId)
  }

  return {
    projectId,
    config,
    load,
    reset,
    save,
    patch,
    classMeta,
    defaultLayoutClassId,
    titleMeta,
    tableCellMeta,
  }
})

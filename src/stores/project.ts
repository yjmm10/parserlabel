import { defineStore } from 'pinia'
import { ref } from 'vue'
import { db } from '@/db/dexie'
import { createProject, now } from '@/utils/id'
import type { Project } from '@/types/models'

/** 项目列表 CRUD（Phase 1 直接读写 Dexie）。 */
export const useProjectStore = defineStore('project', () => {
  const projects = ref<Project[]>([])
  const loading = ref(false)

  async function load() {
    loading.value = true
    try {
      projects.value = await db.projects.orderBy('updatedAt').reverse().toArray()
    } finally {
      loading.value = false
    }
  }

  async function create(name: string, description?: string): Promise<Project> {
    const project = createProject({ name, description })
    await db.projects.put(project)
    await load()
    return project
  }

  async function rename(id: string, patch: { name?: string; description?: string }) {
    const p = await db.projects.get(id)
    if (!p) return
    if (patch.name != null) p.name = patch.name
    if (patch.description != null) p.description = patch.description
    p.updatedAt = now()
    await db.projects.put(p)
    await load()
  }

  async function remove(id: string) {
    await db.projects.delete(id)
    await load()
  }

  return { projects, loading, load, create, rename, remove }
})

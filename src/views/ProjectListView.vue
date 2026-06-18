<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Plus,
  Upload,
  Download,
  Delete,
  EditPen,
  View,
  Reading,
  CopyDocument,
  Promotion,
  Search,
} from '@element-plus/icons-vue'
import { useProjectStore } from '@/stores/project'
import { useDocumentStore } from '@/stores/document'
import { useProjectStats } from '@/composables/useProjectStats'
import { useProjectIO } from '@/composables/useProjectIO'
import { db } from '@/db/dexie'
import UploadDialog from '@/components/common/UploadDialog.vue'
import DocumentMetaDialog from '@/components/layout/DocumentMetaDialog.vue'
import type { Document } from '@/types/models'
import type { DocStatus } from '@/types/enums'

const router = useRouter()
const projectStore = useProjectStore()
const documentStore = useDocumentStore()
const { stats, load: loadStats } = useProjectStats()
const { exportProject, exportDocument, exportDocuments, pickImportFile, exporting, importing } =
  useProjectIO()

const selectedProjectId = ref<string | null>(null)
const uploadVisible = ref(false)
const metaVisible = ref(false)
const editingDoc = ref<Document | null>(null)
const moveVisible = ref(false)
const moveDoc = ref<Document | null>(null)
const moveTarget = ref<string>('')
const importOverwrite = ref(false)

// 文档筛选/排序
const search = ref('')
const fStatus = ref<DocStatus | ''>('')
const fCategory = ref('')
const fLanguage = ref('')
const sortBy = ref<'updatedAt' | 'name' | 'status'>('updatedAt')
const selectedDocs = ref<Document[]>([])

const projectDocCounts = ref<Record<string, number>>({})

const STATUS_LABEL: Record<DocStatus, string> = {
  pending: '待标注',
  in_progress: '进行中',
  done: '已完成',
  reviewed: '已审核',
}
const STATUS_TYPE: Record<DocStatus, '' | 'success' | 'warning' | 'info' | 'primary'> = {
  pending: 'info',
  in_progress: 'warning',
  done: 'success',
  reviewed: 'primary',
}
const CATEGORY_LABEL: Record<string, string> = {
  paper: '论文',
  magazine: '杂志',
  report: '报告',
  article: '文章',
  book: '书籍',
  other: '其他',
}
const LANGUAGE_LABEL: Record<string, string> = {
  zh: '中文',
  en: '英文',
  mixed: '混合',
  other: '其他',
}

const filteredDocs = computed(() => {
  let list = documentStore.documents
  const q = search.value.trim().toLowerCase()
  if (q) list = list.filter((d) => d.name.toLowerCase().includes(q))
  if (fStatus.value) list = list.filter((d) => d.status === fStatus.value)
  if (fCategory.value) list = list.filter((d) => d.meta.category === fCategory.value)
  if (fLanguage.value) list = list.filter((d) => d.meta.language === fLanguage.value)
  const s = sortBy.value
  return [...list].sort((a, b) => {
    if (s === 'name') return a.name.localeCompare(b.name)
    if (s === 'status') return a.status.localeCompare(b.status)
    return a.updatedAt < b.updatedAt ? 1 : -1
  })
})

const currentProject = computed(() =>
  projectStore.projects.find((p) => p.id === selectedProjectId.value) ?? null,
)

async function refreshDocCounts() {
  const all = await db.documents.toArray()
  const m: Record<string, number> = {}
  for (const d of all) m[d.projectId] = (m[d.projectId] ?? 0) + 1
  projectDocCounts.value = m
}

function docProgress(docId: string) {
  return stats.value.docs[docId] ?? { pages: 0, annotated: 0, elements: 0 }
}

async function selectProject(id: string) {
  selectedProjectId.value = id
  search.value = ''
  fStatus.value = ''
  fCategory.value = ''
  fLanguage.value = ''
  await documentStore.loadForProject(id)
  await loadStats(id)
}

async function createProject() {
  const { value } = await ElMessageBox.prompt('项目名称', '新建项目', {
    confirmButtonText: '创建',
    cancelButtonText: '取消',
    inputValidator: (v) => !!v?.trim() || '名称不能为空',
  })
  const p = await projectStore.create(value.trim())
  await refreshDocCounts()
  await selectProject(p.id)
}

async function renameProject(id: string, oldName: string) {
  const { value } = await ElMessageBox.prompt('项目名称', '重命名项目', {
    confirmButtonText: '保存',
    cancelButtonText: '取消',
    inputValue: oldName,
    inputValidator: (v) => !!v?.trim() || '名称不能为空',
  })
  await projectStore.rename(id, { name: value.trim() })
}

async function deleteProject(id: string, name: string) {
  await ElMessageBox.confirm(`删除项目「${name}」？其下文档将一并删除。`, '删除项目', {
    type: 'warning',
  })
  await projectStore.remove(id)
  await refreshDocCounts()
  selectedProjectId.value = null
  ElMessage.success('已删除项目')
}

async function onUploaded() {
  await refreshDocCounts()
  if (selectedProjectId.value) {
    await documentStore.loadForProject(selectedProjectId.value)
    await loadStats(selectedProjectId.value)
  }
}

function openMeta(doc: Document) {
  editingDoc.value = doc
  metaVisible.value = true
}
function annotate(doc: Document) {
  router.push({ name: 'annotate', params: { docId: doc.id, pageIdx: '0' } })
}
function review(doc: Document) {
  router.push({ name: 'review', params: { docId: doc.id, pageIdx: '0' } })
}

async function deleteDoc(doc: Document) {
  await ElMessageBox.confirm(`删除文档「${doc.name}」？`, '删除文档', { type: 'warning' })
  await documentStore.remove(doc.id)
  await refreshDocCounts()
  await loadStats(doc.projectId)
  ElMessage.success('已删除')
}

async function duplicateDoc(doc: Document) {
  await documentStore.duplicate(doc.id)
  await refreshDocCounts()
  await loadStats(doc.projectId)
  ElMessage.success('已复制')
}

function openMove(doc: Document) {
  moveDoc.value = doc
  moveTarget.value = ''
  moveVisible.value = true
}
const moveTargets = computed(() =>
  projectStore.projects.filter((p) => p.id !== moveDoc.value?.projectId),
)
async function confirmMove() {
  if (!moveDoc.value || !moveTarget.value) return
  await documentStore.moveTo(moveDoc.value.id, moveTarget.value)
  await refreshDocCounts()
  await loadStats(moveDoc.value.projectId)
  moveVisible.value = false
  ElMessage.success('已移动')
}

function rowCmd(c: string, row: Document) {
  if (c === 'export') exportDocument(row.id, row.name)
  else if (c === 'duplicate') duplicateDoc(row)
  else if (c === 'move') openMove(row)
  else if (c === 'delete') deleteDoc(row)
}

async function bulkDelete() {
  if (!selectedDocs.value.length) return
  await ElMessageBox.confirm(`删除选中的 ${selectedDocs.value.length} 份文档？`, '批量删除', {
    type: 'warning',
  })
  const ids = selectedDocs.value.map((d) => d.id)
  const pid = selectedDocs.value[0].projectId
  await documentStore.bulkRemove(ids)
  await refreshDocCounts()
  await loadStats(pid)
  selectedDocs.value = []
  ElMessage.success('已批量删除')
}
async function bulkExport() {
  if (!selectedDocs.value.length) return
  await exportDocuments(selectedDocs.value.map((d) => d.id), currentProject.value?.name ?? 'docs')
}
async function bulkStatus(s: DocStatus) {
  if (!selectedDocs.value.length) return
  const pid = selectedDocs.value[0].projectId
  await documentStore.bulkSetStatus(selectedDocs.value.map((d) => d.id), s)
  await loadStats(pid)
  selectedDocs.value = []
  ElMessage.success('已批量更新状态')
}

onMounted(async () => {
  await projectStore.load()
  await refreshDocCounts()
  if (projectStore.projects[0]) await selectProject(projectStore.projects[0].id)
})
</script>

<template>
  <div class="projects-page pl-scroll">
    <div class="projects-layout">
      <!-- 项目列 -->
      <aside class="projects-col">
        <div class="col-head">
          <h1>项目</h1>
          <el-button type="primary" size="small" :icon="Plus" @click="createProject">新建</el-button>
        </div>
        <div class="project-list">
          <template v-if="projectStore.loading">
            <el-skeleton v-for="i in 3" :key="i" :rows="2" animated class="skel-card" />
          </template>
          <template v-else>
            <div
              v-for="p in projectStore.projects"
              :key="p.id"
              class="project-card"
              :class="{ active: p.id === selectedProjectId }"
              @click="selectProject(p.id)"
            >
              <div class="project-top">
                <span class="project-name">{{ p.name }}</span>
                <span class="project-count">{{ projectDocCounts[p.id] ?? 0 }} 文档</span>
              </div>
              <div class="project-desc">{{ p.description || '暂无描述' }}</div>
              <div class="project-actions" @click.stop>
                <el-button text size="small" :icon="EditPen" @click="renameProject(p.id, p.name)" />
                <el-button
                  text
                  size="small"
                  :icon="Download"
                  :loading="exporting"
                  @click="exportProject(p.id, p.name)"
                />
                <el-button text size="small" :icon="Delete" @click="deleteProject(p.id, p.name)" />
              </div>
            </div>
            <el-empty
              v-if="!projectStore.projects.length"
              description="暂无项目"
              :image-size="70"
            >
              <el-button type="primary" size="small" :icon="Plus" @click="createProject">新建项目</el-button>
            </el-empty>
          </template>
        </div>
      </aside>

      <!-- 文档列 -->
      <section class="docs-col">
        <div class="col-head">
          <h1>
            文档
            <span v-if="currentProject" class="proj-tag">{{ currentProject.name }}</span>
          </h1>
          <div class="head-actions">
            <el-checkbox v-if="currentProject" v-model="importOverwrite">覆盖导入</el-checkbox>
            <el-button size="small" :loading="importing" @click="pickImportFile(importOverwrite)">
              导入
            </el-button>
            <el-button
              v-if="currentProject"
              type="primary"
              size="small"
              :icon="Upload"
              @click="uploadVisible = true"
            >
              上传 PDF
            </el-button>
          </div>
        </div>

        <!-- 项目统计条 -->
        <div v-if="currentProject" class="stat-bar">
          <span><b>{{ stats.docCount }}</b> 文档</span>
          <span><b>{{ stats.annotatedPages }}</b>/<b>{{ stats.totalPages }}</b> 页已标注</span>
          <span><b>{{ stats.elementCount }}</b> 元素</span>
          <el-progress
            :percentage="Math.round(stats.progress * 100)"
            :stroke-width="6"
            class="stat-progress"
          />
        </div>

        <!-- 筛选工具条 -->
        <div v-if="currentProject" class="filter-bar">
          <el-input
            v-model="search"
            size="small"
            clearable
            :prefix-icon="Search"
            placeholder="搜索文档名"
            class="search-input"
          />
          <el-select v-model="fStatus" size="small" clearable placeholder="状态" class="filter-sel">
            <el-option v-for="(lbl, k) in STATUS_LABEL" :key="k" :label="lbl" :value="k" />
          </el-select>
          <el-select v-model="fCategory" size="small" clearable placeholder="类别" class="filter-sel">
            <el-option v-for="(lbl, k) in CATEGORY_LABEL" :key="k" :label="lbl" :value="k" />
          </el-select>
          <el-select v-model="fLanguage" size="small" clearable placeholder="语言" class="filter-sel">
            <el-option v-for="(lbl, k) in LANGUAGE_LABEL" :key="k" :label="lbl" :value="k" />
          </el-select>
          <el-select v-model="sortBy" size="small" class="filter-sel sort-sel">
            <el-option label="最近更新" value="updatedAt" />
            <el-option label="名称" value="name" />
            <el-option label="状态" value="status" />
          </el-select>
        </div>

        <!-- 批量操作条 -->
        <transition name="route-fade">
          <div v-if="selectedDocs.length" class="bulk-bar">
            <span>已选 <b>{{ selectedDocs.length }}</b> 份</span>
            <el-button size="small" :icon="Download" @click="bulkExport">批量导出</el-button>
            <el-button size="small" @click="bulkStatus('done')">标为完成</el-button>
            <el-button size="small" @click="bulkStatus('in_progress')">标为进行中</el-button>
            <el-button size="small" type="danger" plain :icon="Delete" @click="bulkDelete">
              批量删除
            </el-button>
          </div>
        </transition>

        <!-- 文档表 -->
        <div class="table-wrap">
          <template v-if="documentStore.loading">
            <el-skeleton v-for="i in 4" :key="i" :rows="1" animated class="skel-row" />
          </template>
          <el-table
            v-else-if="filteredDocs.length"
            :data="filteredDocs"
            stripe
            size="small"
            row-key="id"
            @selection-change="(rows: Document[]) => (selectedDocs = rows)"
          >
            <el-table-column type="selection" width="38" />
            <el-table-column prop="name" label="文档名" min-width="170" show-overflow-tooltip />
            <el-table-column label="类别" width="78">
              <template #default="{ row }">{{ CATEGORY_LABEL[row.meta.category] }}</template>
            </el-table-column>
            <el-table-column label="语言" width="64">
              <template #default="{ row }">{{ LANGUAGE_LABEL[row.meta.language] }}</template>
            </el-table-column>
            <el-table-column label="进度" width="120">
              <template #default="{ row }">
                <div class="cell-progress">
                  <span>{{ docProgress(row.id).annotated }}/{{ docProgress(row.id).pages }}</span>
                  <el-progress
                    :percentage="
                      docProgress(row.id).pages
                        ? Math.round((docProgress(row.id).annotated / docProgress(row.id).pages) * 100)
                        : 0
                    "
                    :stroke-width="5"
                    :show-text="false"
                  />
                </div>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="92">
              <template #default="{ row }">
                <el-tag :type="STATUS_TYPE[row.status as DocStatus]" size="small" effect="light">
                  {{ STATUS_LABEL[row.status as DocStatus] }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="250" fixed="right">
              <template #default="{ row }">
                <el-button size="small" :icon="EditPen" @click="openMeta(row)" />
                <el-button size="small" type="primary" :icon="Reading" @click="annotate(row)">标注</el-button>
                <el-button size="small" :icon="View" @click="review(row)" />
                <el-dropdown trigger="click" @command="(c: string) => rowCmd(c, row)">
                  <el-button size="small" link>更多▾</el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item command="export" :icon="Download">导出文档</el-dropdown-item>
                      <el-dropdown-item command="duplicate" :icon="CopyDocument">复制</el-dropdown-item>
                      <el-dropdown-item command="move" :icon="Promotion">移动到…</el-dropdown-item>
                      <el-dropdown-item command="delete" :icon="Delete" divided>删除</el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </template>
            </el-table-column>
          </el-table>
          <el-empty
            v-else-if="currentProject"
            description="该项目的文档为空，点击右上角上传 PDF"
            :image-size="80"
          >
            <el-button type="primary" size="small" :icon="Upload" @click="uploadVisible = true">
              上传 PDF
            </el-button>
          </el-empty>
          <el-empty v-else description="选择左侧项目开始" :image-size="80" />
        </div>
      </section>
    </div>

    <UploadDialog
      v-if="selectedProjectId"
      v-model="uploadVisible"
      :project-id="selectedProjectId"
      @done="onUploaded"
    />
    <DocumentMetaDialog v-model="metaVisible" :doc="editingDoc" />

    <el-dialog v-model="moveVisible" title="移动文档到…" width="380px">
      <el-select v-model="moveTarget" placeholder="选择目标项目" style="width: 100%">
        <el-option
          v-for="p in moveTargets"
          :key="p.id"
          :label="p.name"
          :value="p.id"
        />
      </el-select>
      <template #footer>
        <el-button @click="moveVisible = false">取消</el-button>
        <el-button type="primary" :disabled="!moveTarget" @click="confirmMove">移动</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.projects-page {
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow: auto;
}
.projects-layout {
  display: flex;
  gap: var(--pl-space-4);
  padding: var(--pl-space-5) var(--pl-space-6);
  height: 100%;
}
.projects-col {
  width: 280px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
}
.docs-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.col-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--pl-space-3);
}
.col-head h1 {
  margin: 0;
  font-size: var(--pl-text-xl);
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: var(--pl-space-2);
}
.proj-tag {
  font-size: var(--pl-text-sm);
  color: var(--pl-text-3);
  font-weight: 400;
}
.head-actions {
  display: flex;
  align-items: center;
  gap: var(--pl-space-2);
}
.project-list {
  flex: 1;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: var(--pl-space-2);
}
.skel-card {
  padding: var(--pl-space-3);
  border: 1px solid var(--pl-border);
  border-radius: var(--pl-radius-md);
}
.project-card {
  position: relative;
  padding: var(--pl-space-3);
  border: 1px solid var(--pl-border);
  border-radius: var(--pl-radius-md);
  cursor: pointer;
  background: var(--pl-surface);
  transition: border-color var(--pl-transition), box-shadow var(--pl-transition);
}
.project-card:hover {
  border-color: var(--pl-text-4);
  box-shadow: var(--pl-shadow-sm);
}
.project-card.active {
  border-color: var(--pl-accent);
  box-shadow: 0 0 0 2px var(--pl-accent-soft);
}
.project-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.project-name {
  font-weight: 600;
  font-size: var(--pl-text-md);
}
.project-count {
  font-size: var(--pl-text-xs);
  color: var(--pl-text-3);
  background: var(--pl-surface-2);
  padding: 1px var(--pl-space-2);
  border-radius: var(--pl-radius-sm);
}
.project-desc {
  font-size: var(--pl-text-sm);
  color: var(--pl-text-3);
  margin: var(--pl-space-1) 0 var(--pl-space-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.project-actions {
  display: flex;
  gap: 0;
  opacity: 0;
  transition: opacity var(--pl-transition);
}
.project-card:hover .project-actions,
.project-card.active .project-actions {
  opacity: 1;
}
.stat-bar {
  display: flex;
  align-items: center;
  gap: var(--pl-space-4);
  padding: var(--pl-space-2) var(--pl-space-3);
  background: var(--pl-surface);
  border: 1px solid var(--pl-border);
  border-radius: var(--pl-radius-md);
  font-size: var(--pl-text-sm);
  color: var(--pl-text-2);
  margin-bottom: var(--pl-space-3);
}
.stat-bar b {
  color: var(--pl-text-1);
}
.stat-progress {
  flex: 1;
  max-width: 220px;
  margin-left: auto;
}
.filter-bar {
  display: flex;
  gap: var(--pl-space-2);
  margin-bottom: var(--pl-space-3);
  flex-wrap: wrap;
}
.search-input {
  width: 200px;
}
.filter-sel {
  width: 110px;
}
.sort-sel {
  width: 130px;
  margin-left: auto;
}
.bulk-bar {
  display: flex;
  align-items: center;
  gap: var(--pl-space-2);
  padding: var(--pl-space-2) var(--pl-space-3);
  margin-bottom: var(--pl-space-3);
  background: var(--pl-accent-soft);
  border: 1px solid var(--pl-border-light);
  border-radius: var(--pl-radius-md);
  font-size: var(--pl-text-sm);
}
.bulk-bar b {
  color: var(--pl-accent);
}
.table-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: var(--pl-surface);
  border: 1px solid var(--pl-border);
  border-radius: var(--pl-radius-md);
}
.skel-row {
  padding: var(--pl-space-3);
}
.cell-progress {
  display: flex;
  align-items: center;
  gap: var(--pl-space-2);
  font-size: var(--pl-text-xs);
  color: var(--pl-text-3);
}
.cell-progress :deep(.el-progress) {
  flex: 1;
}
</style>

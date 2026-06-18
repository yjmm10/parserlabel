<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useAnnotationStore } from '@/stores/annotation'
import { useDocumentStore } from '@/stores/document'
import { useProjectConfigStore } from '@/stores/projectConfig'
import { useUiStore } from '@/stores/ui'
import { usePersistence } from '@/composables/usePersistence'
import { useProjectIO } from '@/composables/useProjectIO'
import { downloadPageExport } from '@/utils/projectExport'
import { useShortcuts } from '@/composables/useShortcuts'
import { useResizable } from '@/composables/useResizable'
import { useTaskAutoInfer } from '@/composables/useTaskAutoInfer'
import AnnotationCanvas from '@/components/annotate/AnnotationCanvas.vue'
import TaskToolbar from '@/components/layout/TaskToolbar.vue'
import PageThumbnails from '@/components/layout/PageThumbnails.vue'
import PropertyPanel from '@/components/layout/PropertyPanel.vue'
import DocumentMetaDialog from '@/components/layout/DocumentMetaDialog.vue'
import ProjectConfigDialog from '@/components/layout/ProjectConfigDialog.vue'
import { db } from '@/db/dexie'
import type { Document, Project } from '@/types/models'

const route = useRoute()
const router = useRouter()
const annotation = useAnnotationStore()
const documentStore = useDocumentStore()
const projectConfig = useProjectConfigStore()
const ui = useUiStore()
const { forceSave } = usePersistence()
const { exportDocument, exporting } = useProjectIO()

const canvasRef = ref<InstanceType<typeof AnnotationCanvas> | null>(null)
const metaVisible = ref(false)
const configVisible = ref(false)
const configProject = ref<Project | null>(null)

const doc = ref<Document | null>(null)
const docId = computed(() => String(route.params.docId))
const pageIdx = computed(() => Number(route.params.pageIdx ?? 0) || 0)
const doubleColumn = computed(() => doc.value?.meta.columnMode === 'double')

// 可拖拽调宽的左右面板（宽度持久化）。
// 左侧缩略图面板应该较窄，因为标注数据才是重点
const leftPanel = useResizable({ storageKey: 'pl.thumbW', initial: 140, min: 100, max: 200 })
const rightPanel = useResizable({ storageKey: 'pl.propW', initial: 312, min: 240, max: 520, invert: true })

useShortcuts({
  onPrev: () => gotoPage(pageIdx.value - 1),
  onNext: () => gotoPage(pageIdx.value + 1),
  onToggleHelp: () => ui.toggleShortcutHelp(),
  getDoubleColumn: () => doubleColumn.value,
})

useTaskAutoInfer(() => doubleColumn.value)

async function loadCurrent() {
  doc.value = (await documentStore.get(docId.value)) ?? null
  if (!doc.value) {
    ElMessage.error('文档不存在')
    router.push('/projects')
    return
  }
  await projectConfig.load(doc.value.projectId)
  await annotation.loadPage(docId.value, pageIdx.value, doc.value.renderScale)
}

async function gotoPage(idx: number) {
  if (!doc.value) return
  if (idx < 0 || idx >= doc.value.pageCount) return
  if (idx === pageIdx.value) return
  // 先落盘当前页，再切换路由；路由变化由下方 watch 触发 loadPage。
  await forceSave()
  router.replace({
    name: 'annotate',
    params: { docId: docId.value, pageIdx: String(idx) },
  })
}

function selectPage(idx: number) {
  gotoPage(idx)
}

async function openProjectConfig() {
  if (!doc.value) return
  configProject.value = (await db.projects.get(doc.value.projectId)) ?? null
  if (!configProject.value) {
    ElMessage.warning('未找到项目信息')
    return
  }
  configVisible.value = true
}

async function exportPage() {
  if (!doc.value) return
  try {
    await downloadPageExport(docId.value, pageIdx.value, doc.value.name)
    ElMessage.success('已导出本页标注')
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '导出失败')
  }
}

onMounted(loadCurrent)

// 路由参数变化（如点缩略图/前进后退）时重新载入。
watch(
  () => [route.params.docId, route.params.pageIdx] as const,
  () => {
    loadCurrent()
  },
)
</script>

<template>
  <div class="annotate-view">
    <TaskToolbar
      :page-idx="pageIdx"
      :page-count="doc?.pageCount ?? 1"
      @prev="gotoPage(pageIdx - 1)"
      @next="gotoPage(pageIdx + 1)"
      @help="ui.toggleShortcutHelp()"
      @fit="canvasRef?.fitStage()"
      @zoom-in="canvasRef?.zoomIn()"
      @zoom-out="canvasRef?.zoomOut()"
      @reset-zoom="canvasRef?.resetCanvasZoom()"
    />

    <div class="annotate-body">
      <div class="thumb-pane" :style="{ width: leftPanel.width + 'px' }">
        <PageThumbnails
          :doc-id="docId"
          :active-idx="pageIdx"
          :render-scale="doc?.renderScale ?? 2"
          @select="selectPage"
        />
      </div>
      <div class="resize-handle" title="拖拽调整宽度" @pointerdown="leftPanel.onDown" />

      <div class="canvas-wrap">
        <AnnotationCanvas ref="canvasRef" />
        <el-button class="config-fab" size="small" type="primary" @click="openProjectConfig">
          项目配置
        </el-button>
      </div>

      <div class="resize-handle" title="拖拽调整宽度" @pointerdown="rightPanel.onDown" />
      <aside class="right-panel" :style="{ width: rightPanel.width + 'px' }">
        <PropertyPanel />
        <div class="doc-actions">
          <el-button size="small" @click="metaVisible = true">文档信息</el-button>
          <el-button size="small" @click="exportPage">导出本页</el-button>
          <el-button size="small" @click="router.push({ name: 'review', params: { docId, pageIdx } })">
            可视化
          </el-button>
          <el-button
            size="small"
            :loading="exporting"
            :disabled="!doc"
            @click="doc && exportDocument(doc.id, doc.name)"
          >
            导出文档
          </el-button>
        </div>
      </aside>
    </div>

    <DocumentMetaDialog v-if="doc" v-model="metaVisible" :doc="doc" />
    <ProjectConfigDialog v-model="configVisible" :project="configProject" />
  </div>
</template>

<style scoped>
.annotate-view {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  background: var(--pl-bg);
  overflow: hidden;
}
.annotate-body {
  flex: 1;
  display: flex;
  min-height: 0;
  overflow: hidden; /* 防止主体区域滚动条 */
}
.thumb-pane {
  flex-shrink: 0;
  min-width: 0;
  min-height: 0; /* 确保flex子元素正确收缩 */
  display: flex; /* 使内部缩略图可以正确布局 */
  flex-direction: column;
}
.resize-handle {
  width: 5px;
  flex-shrink: 0;
  cursor: col-resize;
  background: transparent;
  position: relative;
  z-index: 5;
  transition: background var(--pl-transition);
}
.resize-handle:hover {
  background: var(--pl-accent-soft);
}
.canvas-wrap {
  flex: 1;
  min-width: 0;
  min-height: 0; /* 确保flex子元素正确收缩 */
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--pl-canvas-bg);
  overflow: hidden; /* 防止画布区域滚动条 */
  /* 确保小画布居中显示时不会产生额外空间 */
}
.config-fab {
  position: absolute;
  right: var(--pl-space-4);
  bottom: var(--pl-space-4);
  z-index: 20;
  box-shadow: var(--pl-shadow-md);
}
.right-panel {
  flex-shrink: 0;
  min-width: 0;
  min-height: 0; /* 确保flex子元素正确收缩 */
  display: flex;
  flex-direction: column;
  background: var(--pl-surface);
  overflow: hidden; /* 外层容器不滚动 */
  height: 100%; /* 确保面板占据父容器的完整高度 */
}
.doc-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pl-space-2);
  padding: var(--pl-space-2) var(--pl-space-3);
  border-top: 1px solid var(--pl-border);
  background: var(--pl-surface);
  flex-shrink: 0; /* 确保按钮区域不会被压缩 */
  min-height: fit-content; /* 确保按钮区域始终可见 */
}
</style>

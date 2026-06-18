<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Plus, Delete, Rank } from '@element-plus/icons-vue'
import { moveArrayItem, useTableRowReorder } from '@/composables/useTableRowReorder'
import { useProjectConfigStore } from '@/stores/projectConfig'
import { db } from '@/db/dexie'
import type { Project } from '@/types/models'
import type { ProjectConfig } from '@/types/projectConfig'
import {
  CLASS_HOTKEY_OPTIONS,
  createLayoutClass,
  createTableCellClass,
  createTitleLevel,
  defaultProjectConfig,
  applyLayoutFillOpacityBatch,
  applyTableCellFillOpacityBatch,
  normalizeLayoutClasses,
  normalizeTableCellClasses,
  normalizeTitleLevels,
  OCR_TEXT_FONT_OPTIONS,
  resolveDefaultLayoutClassId,
  resolveDefaultTableCellType,
  resolveProjectConfig,
  validateProjectConfig,
} from '@/types/projectConfig'

const props = withDefaults(
  defineProps<{ modelValue: boolean; project: Project | null; live?: boolean }>(),
  { live: true },
)
const emit = defineEmits<{ 'update:modelValue': [v: boolean] }>()

const projectConfig = useProjectConfigStore()
const draft = ref<ProjectConfig>(defaultProjectConfig())
const otherProjects = ref<Project[]>([])
const layoutTableRef = ref<HTMLElement | null>(null)
const titleTableRef = ref<HTMLElement | null>(null)
const cellTableRef = ref<HTMLElement | null>(null)
const layoutClassOptions = computed(() =>
  draft.value.layout.classes.map((c) => ({ label: c.label, value: c.id })),
)
let applyTimer: ReturnType<typeof setTimeout> | null = null
let syncing = false

watch(
  () => [props.modelValue, props.project?.id] as const,
  async ([open, pid]) => {
    if (!open || !pid || !props.project) return
    await projectConfig.load(pid)
    otherProjects.value = (await db.projects.toArray()).filter((p) => p.id !== pid)
    syncing = true
    draft.value = structuredClone(projectConfig.config)
    syncing = false
  },
  { immediate: true },
)

// ---- 配置导入 / 导出 / 跨项目复制 ----
function exportConfig() {
  const blob = new Blob([JSON.stringify(draft.value, null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${props.project?.name ?? 'config'}.parserlabel-config.json`
  a.click()
  URL.revokeObjectURL(url)
  ElMessage.success('配置已导出')
}

function importConfig() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.onchange = async () => {
    const f = input.files?.[0]
    if (!f) return
    try {
      const data = JSON.parse(await f.text())
      const resolved = resolveProjectConfig(data)
      const errs = validateProjectConfig(resolved) ?? []
      if (errs.length) throw new Error(errs[0])
      syncing = true
      draft.value = structuredClone(resolved)
      syncing = false
      await projectConfig.save(resolved)
      ElMessage.success('配置已导入')
    } catch (e) {
      ElMessage.error('配置文件无效：' + (e instanceof Error ? e.message : ''))
    }
  }
  input.click()
}

async function copyFrom(srcId: string) {
  const src = await db.projects.get(srcId)
  const resolved = resolveProjectConfig(src?.config)
  syncing = true
  draft.value = structuredClone(resolved)
  syncing = false
  await projectConfig.save(resolved)
  ElMessage.success(`已从「${src?.name ?? ''}」复制配置`)
}

function buildNormalized(source: ProjectConfig): ProjectConfig {
  const classes = normalizeLayoutClasses(source.layout.classes)
  const cellClasses = normalizeTableCellClasses(source.table.cellClasses)
  return {
    ...source,
    layout: {
      defaultFillOpacity: source.layout.defaultFillOpacity,
      defaultClassId: resolveDefaultLayoutClassId(classes, source.layout.defaultClassId),
      classes,
    },
    table: {
      ...source.table,
      cellClasses,
      defaultCellType: resolveDefaultTableCellType(cellClasses, source.table.defaultCellType),
    },
    title: { levels: normalizeTitleLevels(source.title.levels) },
  }
}

async function applyLive() {
  if (!props.project || !props.live) return
  const normalized = buildNormalized(draft.value)
  const err = validateProjectConfig(normalized)
  if (err) return
  const resolved = resolveProjectConfig(normalized)
  await projectConfig.save(resolved)
  syncing = true
  draft.value = structuredClone(resolved)
  syncing = false
}

function scheduleApply() {
  if (!props.live || syncing) return
  if (applyTimer) clearTimeout(applyTimer)
  applyTimer = setTimeout(() => {
    applyTimer = null
    void applyLive()
  }, 280)
}

watch(
  draft,
  () => {
    if (!props.modelValue) return
    scheduleApply()
  },
  { deep: true },
)

function onClassesReordered() {
  void applyLive()
}

const layoutRowReorder = useTableRowReorder(layoutTableRef, (from, to) => {
  moveArrayItem(draft.value.layout.classes, from, to)
  onClassesReordered()
})
const titleRowReorder = useTableRowReorder(titleTableRef, (from, to) => {
  moveArrayItem(draft.value.title.levels, from, to)
  onClassesReordered()
})
const cellRowReorder = useTableRowReorder(cellTableRef, (from, to) => {
  moveArrayItem(draft.value.table.cellClasses, from, to)
  onClassesReordered()
})

function addTableCellClass() {
  draft.value.table.cellClasses.push(
    createTableCellClass(
      draft.value.table.cellClasses,
      draft.value.table.defaultCellFillOpacity,
    ),
  )
  void applyLive()
}

function setBatchTableCellFillOpacity(v: number) {
  draft.value.table = applyTableCellFillOpacityBatch(draft.value.table, v)
}

function removeTableCellClass(index: number) {
  if (draft.value.table.cellClasses.length <= 1) {
    ElMessage.warning('至少保留一个细粒度类别')
    return
  }
  const removed = draft.value.table.cellClasses[index]
  draft.value.table.cellClasses.splice(index, 1)
  if (draft.value.table.defaultCellType === removed.id) {
    draft.value.table.defaultCellType = draft.value.table.cellClasses[0].id
  }
  void applyLive()
}

function addLayoutClass() {
  draft.value.layout.classes.push(
    createLayoutClass(draft.value.layout.classes, draft.value.layout.defaultFillOpacity),
  )
  void applyLive()
}

function setBatchLayoutFillOpacity(v: number) {
  draft.value.layout = applyLayoutFillOpacityBatch(draft.value.layout, v)
}

function removeLayoutClass(index: number) {
  if (draft.value.layout.classes.length <= 1) {
    ElMessage.warning('至少保留一个版面类别')
    return
  }
  const removed = draft.value.layout.classes[index]
  draft.value.layout.classes.splice(index, 1)
  if (draft.value.layout.defaultClassId === removed.id) {
    draft.value.layout.defaultClassId = draft.value.layout.classes[0].id
  }
  void applyLive()
}

function addTitleLevel() {
  draft.value.title.levels.push(createTitleLevel(draft.value.title.levels))
  void applyLive()
}

function removeTitleLevel(index: number) {
  if (draft.value.title.levels.length <= 1) {
    ElMessage.warning('至少保留一个标题层级')
    return
  }
  draft.value.title.levels.splice(index, 1)
  void applyLive()
}

async function resetToDefault() {
  draft.value = defaultProjectConfig()
  await applyLive()
  ElMessage.success('已恢复默认模板')
}

function closeDialog() {
  void applyLive()
  emit('update:modelValue', false)
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :title="project ? `项目配置 · ${project.name}` : '项目配置'"
    width="760px"
    top="8vh"
    draggable
    :close-on-click-modal="false"
    class="project-config-dialog"
    @update:model-value="(v: boolean) => (v ? emit('update:modelValue', v) : closeDialog())"
  >
    <p v-if="live" class="live-hint">修改实时应用到画布（可拖拽标题栏移动窗口）</p>
    <div class="config-io">
      <el-button size="small" plain @click="exportConfig">导出配置</el-button>
      <el-button size="small" plain @click="importConfig">导入配置</el-button>
      <el-dropdown
        v-if="otherProjects.length"
        trigger="click"
        @command="(c: string) => copyFrom(c)"
      >
        <el-button size="small" plain>复制自…</el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-for="p in otherProjects" :key="p.id" :command="p.id">
              {{ p.name }}
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
    <el-tabs v-if="project">
      <el-tab-pane label="版面检测">
        <div class="tab-head">
          <p class="tab-hint">类别颜色与填充透明度在各标注任务中统一生效；可拖拽左侧手柄调整顺序，并指定默认类别与数字快捷键（1–9）。</p>
          <el-button size="small" type="primary" :icon="Plus" @click="addLayoutClass">添加类别</el-button>
        </div>
        <div class="batch-opacity">
          <span>全部类别填充透明度（批量）</span>
          <el-slider
            :model-value="draft.layout.defaultFillOpacity"
            :min="0"
            :max="1"
            :step="0.02"
            :format-tooltip="(v: number) => `${Math.round(v * 100)}%`"
            @update:model-value="setBatchLayoutFillOpacity"
          />
        </div>
        <div ref="layoutTableRef" class="sortable-table-wrap">
        <el-table
          :data="draft.layout.classes"
          size="small"
          max-height="360"
          :row-class-name="layoutRowReorder.rowClassName"
        >
          <el-table-column label="" width="36" align="center" class-name="drag-col">
            <template #default="{ $index }">
              <span
                class="drag-handle"
                title="拖拽调整顺序"
                @mousedown="layoutRowReorder.onHandleMouseDown($index, $event)"
              >
                <el-icon><Rank /></el-icon>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="默认" width="52" align="center">
            <template #default="{ row }">
              <el-radio v-model="draft.layout.defaultClassId" :value="row.id" />
            </template>
          </el-table-column>
          <el-table-column label="id" width="130">
            <template #default="{ row }">
              <el-input v-model="row.id" size="small" placeholder="如 text" />
            </template>
          </el-table-column>
          <el-table-column label="显示名" width="110">
            <template #default="{ row }">
              <el-input v-model="row.label" size="small" />
            </template>
          </el-table-column>
          <el-table-column label="颜色" width="70">
            <template #default="{ row }">
              <el-color-picker v-model="row.stroke" size="small" />
            </template>
          </el-table-column>
          <el-table-column label="快捷键" width="88">
            <template #default="{ row }">
              <el-select v-model="row.hotkey" size="small" clearable placeholder="—">
                <el-option
                  v-for="k in CLASS_HOTKEY_OPTIONS"
                  :key="k"
                  :label="k"
                  :value="k"
                />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="填充透明度" min-width="140">
            <template #default="{ row }">
              <el-slider v-model="row.fillOpacity" :min="0" :max="1" :step="0.02" />
            </template>
          </el-table-column>
          <el-table-column label="" width="52" fixed="right">
            <template #default="{ $index }">
              <el-button text type="danger" :icon="Delete" @click="removeLayoutClass($index)" />
            </template>
          </el-table-column>
        </el-table>
        </div>
      </el-tab-pane>

      <el-tab-pane label="阅读顺序">
        <el-form label-width="120px" size="small">
          <el-form-item label="路径颜色">
            <el-color-picker v-model="draft.reading.pathColor" />
          </el-form-item>
          <el-form-item label="路径最细 (pt)">
            <el-input-number v-model="draft.reading.pathMinWidth" :min="0.5" :max="20" :step="0.5" />
          </el-form-item>
          <el-form-item label="路径最粗 (pt)">
            <el-input-number v-model="draft.reading.pathMaxWidth" :min="1" :max="30" :step="0.5" />
          </el-form-item>
          <el-form-item label="背景图片不透明度">
            <el-slider v-model="draft.reading.bgOpacity" :min="0" :max="1" :step="0.05" style="width: 240px" />
          </el-form-item>
          <p class="tab-hint">仅调节 PDF 底图，不影响 bbox 颜色与填充（与各任务共用版面配置）。</p>
          <el-form-item label="已排序徽标">
            <el-color-picker v-model="draft.reading.rankBadgeColor" />
          </el-form-item>
          <el-form-item label="未排序徽标">
            <el-color-picker v-model="draft.reading.unrankedBadgeColor" />
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane label="标题层级">
        <div class="tab-head">
          <p class="tab-hint">可按项目增删层级；拖拽左侧手柄调整顺序；数字键 1–9 按表中顺序对应（自上而下）。标签在框外左上角。</p>
          <el-button size="small" type="primary" :icon="Plus" @click="addTitleLevel">添加层级</el-button>
        </div>
        <div ref="titleTableRef" class="sortable-table-wrap">
        <el-table
          :data="draft.title.levels"
          size="small"
          max-height="280"
          :row-class-name="titleRowReorder.rowClassName"
        >
          <el-table-column label="" width="36" align="center" class-name="drag-col">
            <template #default="{ $index }">
              <span
                class="drag-handle"
                title="拖拽调整顺序"
                @mousedown="titleRowReorder.onHandleMouseDown($index, $event)"
              >
                <el-icon><Rank /></el-icon>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="层级值" width="90">
            <template #default="{ row }">
              <el-input-number v-model="row.level" :min="1" :max="99" :step="1" size="small" controls-position="right" />
            </template>
          </el-table-column>
          <el-table-column label="显示名" width="100">
            <template #default="{ row }">
              <el-input v-model="row.label" size="small" />
            </template>
          </el-table-column>
          <el-table-column label="颜色" width="70">
            <template #default="{ row }">
              <el-color-picker v-model="row.stroke" size="small" />
            </template>
          </el-table-column>
          <el-table-column label="填充透明度" min-width="140">
            <template #default="{ row }">
              <el-slider v-model="row.fillOpacity" :min="0" :max="1" :step="0.02" />
            </template>
          </el-table-column>
          <el-table-column label="" width="52" fixed="right">
            <template #default="{ $index }">
              <el-button text type="danger" :icon="Delete" @click="removeTitleLevel($index)" />
            </template>
          </el-table-column>
        </el-table>
        </div>
      </el-tab-pane>

      <el-tab-pane label="表格单元格">
        <el-form label-width="140px" size="small">
          <el-form-item label="可操作容器">
            <el-select
              v-model="draft.table.containerTypes"
              multiple
              collapse-tags
              collapse-tags-tooltip
              placeholder="从版面类别中选择，如 table、image"
              style="width: 100%"
            >
              <el-option
                v-for="opt in layoutClassOptions"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="容器裁剪掩码">
            <el-switch v-model="draft.table.clipToContainer" active-text="绘制结果裁剪到容器内" />
          </el-form-item>
          <p class="tab-hint tab-hint-block">
            F4 类似版面检测画框：可在容器 bbox 内（含边框上）拖拽绘制；已有细粒度框内不可嵌套绘制。数字键按各类别绑定的快捷键设类。
          </p>
        </el-form>
        <div class="tab-head">
          <span class="tab-subtitle">细粒度类别（可拖拽左侧手柄调整顺序）</span>
          <el-button size="small" type="primary" :icon="Plus" @click="addTableCellClass">
            添加类别
          </el-button>
        </div>
        <div class="batch-opacity">
          <span>全部细粒度填充透明度（批量）</span>
          <el-slider
            :model-value="draft.table.defaultCellFillOpacity"
            :min="0"
            :max="1"
            :step="0.02"
            :format-tooltip="(v: number) => `${Math.round(v * 100)}%`"
            @update:model-value="setBatchTableCellFillOpacity"
          />
        </div>
        <div ref="cellTableRef" class="sortable-table-wrap">
        <el-table
          :data="draft.table.cellClasses"
          size="small"
          max-height="280"
          :row-class-name="cellRowReorder.rowClassName"
        >
          <el-table-column label="" width="36" align="center" class-name="drag-col">
            <template #default="{ $index }">
              <span
                class="drag-handle"
                title="拖拽调整顺序"
                @mousedown="cellRowReorder.onHandleMouseDown($index, $event)"
              >
                <el-icon><Rank /></el-icon>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="默认" width="52" align="center">
            <template #default="{ row }">
              <el-radio v-model="draft.table.defaultCellType" :value="row.id" />
            </template>
          </el-table-column>
          <el-table-column label="id" width="120">
            <template #default="{ row }">
              <el-input v-model="row.id" size="small" placeholder="如 cell" />
            </template>
          </el-table-column>
          <el-table-column label="显示名" width="100">
            <template #default="{ row }">
              <el-input v-model="row.label" size="small" />
            </template>
          </el-table-column>
          <el-table-column label="颜色" width="70">
            <template #default="{ row }">
              <el-color-picker v-model="row.stroke" size="small" />
            </template>
          </el-table-column>
          <el-table-column label="快捷键" width="88">
            <template #default="{ row }">
              <el-select v-model="row.hotkey" size="small" clearable placeholder="—">
                <el-option
                  v-for="k in CLASS_HOTKEY_OPTIONS"
                  :key="k"
                  :label="k"
                  :value="k"
                />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="填充透明度" min-width="130">
            <template #default="{ row }">
              <el-slider v-model="row.fillOpacity" :min="0" :max="1" :step="0.02" />
            </template>
          </el-table-column>
          <el-table-column label="" width="52" fixed="right">
            <template #default="{ $index }">
              <el-button text type="danger" :icon="Delete" @click="removeTableCellClass($index)" />
            </template>
          </el-table-column>
        </el-table>
        </div>
      </el-tab-pane>

      <el-tab-pane label="文本识别">
        <el-form label-width="140px" size="small">
          <el-form-item label="bbox 不透明度">
            <el-slider v-model="draft.ocr.bboxOpacity" :min="0" :max="1" :step="0.05" style="width: 240px" />
          </el-form-item>
          <el-form-item label="画布显示文本">
            <el-switch v-model="draft.ocr.showTextOverlay" />
          </el-form-item>
          <el-form-item label="文本字体">
            <el-select v-model="draft.ocr.textFontFamily" style="width: 240px">
              <el-option
                v-for="opt in OCR_TEXT_FONT_OPTIONS"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="文本颜色">
            <el-color-picker v-model="draft.ocr.textColor" />
          </el-form-item>
          <p class="tab-hint">仅在 F5 文本识别任务生效；可调节 bbox 遮挡程度、画布文本开关，以及叠加文本的字体与颜色。</p>
        </el-form>
      </el-tab-pane>

      <el-tab-pane label="跨页">
        <el-form label-width="120px" size="small">
          <el-form-item label="连线颜色">
            <el-color-picker v-model="draft.crosspage.connectorColor" />
          </el-form-item>
          <el-form-item label="连线粗细 (pt)">
            <el-input-number v-model="draft.crosspage.connectorWidth" :min="0.5" :max="10" :step="0.5" />
          </el-form-item>
        </el-form>
      </el-tab-pane>
    </el-tabs>

    <template #footer>
      <el-button @click="resetToDefault">恢复默认模板</el-button>
      <el-button type="primary" @click="closeDialog">关闭</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.live-hint {
  font-size: 12px;
  color: #909399;
  margin: 0 0 10px;
}
.config-io {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}
.tab-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}
.batch-opacity {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
  font-size: 12px;
  color: #606266;
  padding: 0 4px;
}
.tab-hint {
  font-size: 12px;
  color: #909399;
  margin: 0;
  flex: 1;
  line-height: 1.5;
}
.tab-hint-block {
  margin: -4px 0 12px;
}
.tab-subtitle {
  font-size: 13px;
  color: #606266;
}
.sortable-table-wrap :deep(.drag-handle) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  color: #c0c4cc;
  cursor: grab;
  border-radius: 4px;
}
.sortable-table-wrap :deep(.drag-handle:hover) {
  color: #909399;
  background: #f5f7fa;
}
.sortable-table-wrap :deep(.config-sortable-row.is-dragging) {
  opacity: 0.55;
}
.sortable-table-wrap :deep(.config-sortable-row.is-drop-target td) {
  box-shadow: inset 0 2px 0 #409eff;
}
</style>

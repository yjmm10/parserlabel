<script setup lang="ts">
import { computed } from 'vue'
import { useAnnotationStore } from '@/stores/annotation'
import { useTaskStore } from '@/stores/task'
import { useProjectConfigStore } from '@/stores/projectConfig'
import { TASKS } from '@/types/enums'
import { bboxDeleteTarget } from '@/utils/annotationPermissions'
import { isTableContainerType, normalizeCellType } from '@/utils/tableSubBoxes'

const annotation = useAnnotationStore()
const task = useTaskStore()
const projectConfig = useProjectConfigStore()

const layoutClasses = computed(() => projectConfig.config.layout.classes)
const titleLevels = computed(() => projectConfig.config.title.levels)
const tableCellTypes = computed(() => projectConfig.config.table.cellClasses)

const el = computed(() => annotation.selectedElement)

const tableContainerEl = computed(() => {
  if (task.active !== 'table' || !el.value) return null
  return isTableContainerType(projectConfig.config.table, el.value.type) ? el.value : null
})

const ocrEditText = computed(() => {
  if (task.active !== 'ocr' || !el.value) return ''
  const cell = annotation.selectedTableCell
  if (cell) return cell.text ?? ''
  return el.value.text ?? ''
})

const taskLabel = computed(() => TASKS.find((t) => t.type === task.active)?.label ?? task.active)

const canDeleteLayoutElement = computed(
  () => bboxDeleteTarget(task.active, annotation.selectedTableCellId) === 'layout-element',
)
const canDeleteTableCell = computed(
  () => bboxDeleteTarget(task.active, annotation.selectedTableCellId) === 'table-cell',
)

function setSelectedCellType(typeId: string) {
  const container = tableContainerEl.value
  const cellId = annotation.selectedTableCellId
  if (!container || !cellId) return
  annotation.setTableCellType(container.id, cellId, typeId)
}

function onOcrTextChange(v: string) {
  if (!el.value) return
  if (annotation.selectedTableCell) {
    annotation.setTableCellText(el.value.id, annotation.selectedTableCell.id, v)
  } else {
    annotation.setText(el.value.id, v)
  }
}

const taskDragHint = computed(() => {
  switch (task.active) {
    case 'layout':
      return '在页面内拖拽绘制版面框；页面外任意位置拖拽平移画布。'
    case 'reading':
      return '框内左上角显示序号；在框内任意位置拖拽到目标框可调整顺序；双击框体可编辑序号。'
    case 'title':
      return task.titleOnlyMode
        ? '仅显示已设层级的标题；框外左上角显示层级标签；数字键按配置顺序设层级，~ 清除。'
        : '框外左上角显示层级标签；数字键按配置顺序设层级，~ 清除；框内拖拽可转移层级。'
    case 'table':
      return '在容器内拖拽绘制细粒度框；悬停已有框为手形可移动，四角为缩放；不可在已有框内部起笔。'
    case 'ocr':
      return '双击框体编辑 OCR 文本；画布文本显示请在项目配置中设置；本任务不可调整框大小（请在 F1/F4 中操作）。'
    case 'crosspage':
      return '在框内任意位置拖拽到另一元素框，建立跨页续接。'
    default:
      return ''
  }
})

// 限制拖拽提示文本的长度，避免占用过多空间
const shortTaskHint = computed(() => {
  const hint = taskDragHint.value
  return hint.length > 100 ? hint.substring(0, 97) + '...' : hint
})

function setType(t: string) {
  if (el.value) annotation.setElementType(el.value.id, t)
}
function setLevel(l: number) {
  if (el.value) annotation.setTitleLevel(el.value.id, l)
}
function clearLevel() {
  if (el.value) annotation.setTitleLevel(el.value.id, null)
}

function bulkType(t: string) {
  annotation.bulkSetType(annotation.selectedIds, t)
}
function bulkLevel(l: number) {
  annotation.bulkSetTitleLevel(annotation.selectedIds, l)
}
function bulkClearLevel() {
  annotation.selectedIds.forEach((id) => annotation.setTitleLevel(id, null))
}

const rankMax = computed(() => {
  if (!el.value) return 1
  const n = annotation.rankedElements.length
  return el.value.rank != null ? Math.max(1, n) : Math.max(1, n + 1)
})

function applyRank(v: number | undefined) {
  if (!el.value || v == null || Number.isNaN(v)) return
  annotation.setRankAt(el.value.id, Math.round(v))
}
</script>

<template>
  <div class="prop-panel">
    <p class="task-name">当前任务：{{ taskLabel }}</p>
    <p class="drag-hint" :title="taskDragHint">{{ shortTaskHint }}</p>

    <div v-if="annotation.selectedIds.length > 1" class="multi-banner section">
      <div class="section-title">已选 {{ annotation.selectedIds.length }} 个元素</div>
      <div v-if="task.active === 'layout'" class="level-row">
        <el-button
          v-for="(c, i) in layoutClasses"
          :key="c.id"
          size="small"
          :title="`设为 ${c.label}`"
          @click="bulkType(c.id)"
        >
          {{ i + 1 }}·{{ c.label }}
        </el-button>
      </div>
      <div v-if="task.active === 'title'" class="level-row">
        <el-button v-for="l in titleLevels" :key="l.level" size="small" @click="bulkLevel(l.level)">
          {{ l.label }}
        </el-button>
        <el-button size="small" @click="bulkClearLevel">清除</el-button>
      </div>
      <el-button
        v-if="canDeleteLayoutElement"
        type="danger"
        size="small"
        plain
        class="del-btn"
        @click="annotation.removeSelected()"
      >
        批量删除（Delete）
      </el-button>
      <p class="hint">Ctrl/⌘ + 点击多选；数字键可批量设类别/层级。</p>
    </div>

    <div v-if="task.active === 'title'" class="section">
      <div class="section-title">显示选项</div>
      <el-switch
        :model-value="task.titleOnlyMode"
        active-text="仅显示标题内容"
        @update:model-value="task.setTitleOnlyMode"
      />
      <p class="hint">开启后隐藏未设置层级的元素，便于专注标题标注</p>
    </div>

    <template v-if="!el">
      <el-empty description="选中元素可在面板中微调（主操作为画布拖拽）" :image-size="60" />
    </template>

    <template v-else>
      <div v-if="task.active === 'layout'" class="section">
        <div class="section-title">类别（版面检测）</div>
        <el-select
          :model-value="el.type"
          size="small"
          @update:model-value="(v: string) => setType(v)"
        >
          <el-option
            v-for="c in layoutClasses"
            :key="c.id"
            :label="c.hotkey ? `${c.label} (${c.hotkey})` : c.label"
            :value="c.id"
          />
        </el-select>
        <p class="hint">快捷键：按项目配置中为各类别绑定的数字键（1–9）快速设类</p>
      </div>

      <div v-if="task.active === 'title'" class="section">
        <div class="section-title">标题层级</div>
        <div class="level-row">
          <el-button
            v-for="l in titleLevels"
            :key="l.level"
            size="small"
            :type="el.titleLevel === l.level ? 'warning' : ''"
            @click="setLevel(l.level)"
          >
            {{ l.label }}
          </el-button>
          <el-button size="small" @click="clearLevel">清除</el-button>
        </div>
        <p class="hint">快捷键：1–4 设层级，~ 清除；框外左上角显示层级标签</p>
      </div>

      <div v-if="task.active === 'reading'" class="section">
        <div class="section-title">阅读顺序</div>
        <div class="rank-row">
          <span>序号：</span>
          <el-input-number
            :model-value="el.rank ?? undefined"
            :min="1"
            :max="rankMax"
            :step="1"
            size="small"
            controls-position="right"
            placeholder="未排序"
            @change="applyRank"
          />
          <span class="rank-total">/ {{ rankMax }}</span>
          <el-button
            v-if="el.rank != null"
            size="small"
            link
            type="danger"
            @click="annotation.removeFromOrder(el.id)"
          >
            移出
          </el-button>
        </div>
        <p class="hint">
          拖拽/改序号：仅重排 [起点,终点] 区间内元素，区间外序号不变。路径线从各框中心穿过、由细渐粗。
        </p>
      </div>

      <div v-if="task.active === 'ocr'" class="section">
        <div class="section-title">文本识别（OCR）</div>
        <el-input
          :model-value="ocrEditText"
          type="textarea"
          :rows="6"
          :placeholder="
            annotation.selectedTableCell ? '编辑细粒度框文本' : '识别/编辑该元素文本'
          "
          size="small"
          @update:model-value="onOcrTextChange"
        />
        <p class="hint">双击画布上的框可快速编辑；文本过长时自动缩小字号以完整显示；框大小请在 F1 版面检测或 F4 表格任务中调整</p>
      </div>

      <div v-if="task.active === 'table'" class="section">
        <div class="section-title">表格单元格</div>
        <template v-if="tableContainerEl">
          <div v-if="tableContainerEl.cells?.length" class="cell-list">
            <div
              v-for="c in tableContainerEl.cells"
              :key="c.id"
              class="cell-item"
              :class="{ active: annotation.selectedTableCellId === c.id }"
              @click="annotation.selectTableCell(c.id)"
            >
              {{ projectConfig.tableCellMeta(normalizeCellType(c)).label }}
              <span class="cell-meta">行{{ c.row }} 列{{ c.col }}</span>
            </div>
          </div>
          <el-empty v-else description="在容器内拖拽绘制细粒度框" :image-size="48" />
          <el-select
            v-if="annotation.selectedTableCell && tableContainerEl"
            :model-value="normalizeCellType(annotation.selectedTableCell)"
            size="small"
            class="cell-type"
            placeholder="细粒度类别"
            @update:model-value="setSelectedCellType"
          >
            <el-option
              v-for="c in tableCellTypes"
              :key="c.id"
              :label="c.hotkey ? `${c.label} (${c.hotkey})` : c.label"
              :value="c.id"
            />
          </el-select>
          <el-input
            v-if="annotation.selectedTableCell"
            :model-value="annotation.selectedTableCell.text ?? ''"
            type="textarea"
            :rows="2"
            size="small"
            placeholder="细粒度框文本（可选）"
            class="cell-text"
            @update:model-value="
              (v: string) =>
                tableContainerEl &&
                annotation.selectedTableCell &&
                annotation.setTableCellText(tableContainerEl.id, annotation.selectedTableCell.id, v)
            "
          />
        </template>
        <el-alert
          v-else
          type="info"
          :closable="false"
          show-icon
          title="请先选中项目配置中允许的容器类别元素（如 table、image）"
        />
      </div>

      <div v-if="task.active === 'crosspage'" class="section">
        <div class="section-title">跨页续接</div>
        <p class="hint">已链接：{{ el.crossPage?.linkedTo ?? '无' }}</p>
        <el-button
          v-if="el.crossPage?.linkedTo"
          size="small"
          @click="annotation.setCrossPageLink(el.id, null)"
        >
          清除链接
        </el-button>
      </div>

      <div class="section">
        <div class="section-title">边界框（PDF pt）</div>
        <div class="bbox-grid">
          <span>x: {{ Math.round(el.bbox[0]) }}</span>
          <span>y: {{ Math.round(el.bbox[1]) }}</span>
          <span>w: {{ Math.round(el.bbox[2] - el.bbox[0]) }}</span>
          <span>h: {{ Math.round(el.bbox[3] - el.bbox[1]) }}</span>
        </div>
      </div>

      <el-button
        v-if="canDeleteLayoutElement"
        type="danger"
        size="small"
        plain
        class="del-btn"
        @click="annotation.removeSelected()"
      >
        删除元素（Delete）
      </el-button>
      <el-button
        v-if="canDeleteTableCell"
        type="danger"
        size="small"
        plain
        class="del-btn"
        @click="annotation.removeSelectedTableCell()"
      >
        删除细粒度框（Delete）
      </el-button>
    </template>
  </div>
</template>

<style scoped>
.prop-panel {
  padding: var(--pl-space-3);
  width: 100%;
  background: var(--pl-surface);
  overflow-y: auto;
  overflow-x: hidden;
  flex: 1;
  min-height: 0;
  /* 确保不会超出父容器 */
  box-sizing: border-box;
  /* 关键：限制最大高度，为底部按钮预留空间 */
  max-height: calc(100% - 60px);
}
.task-name {
  font-size: var(--pl-text-xs);
  color: var(--pl-text-3);
  margin: 0 0 var(--pl-space-1);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.drag-hint {
  font-size: var(--pl-text-sm);
  color: var(--pl-text-2);
  margin: 0 0 var(--pl-space-3);
  line-height: 1.5;
  padding: var(--pl-space-2);
  background: var(--pl-surface-2);
  border-radius: var(--pl-radius-md);
}
.section {
  margin-bottom: var(--pl-space-4);
}
.section-title {
  font-size: var(--pl-text-xs);
  color: var(--pl-text-3);
  margin-bottom: var(--pl-space-2);
  font-weight: 500;
}
.level-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pl-space-2);
}
.rank-row {
  display: flex;
  align-items: center;
  gap: var(--pl-space-2);
  font-size: var(--pl-text-base);
  flex-wrap: wrap;
}
.rank-total {
  font-size: var(--pl-text-sm);
  color: var(--pl-text-3);
}
.hint {
  font-size: var(--pl-text-xs);
  color: var(--pl-text-4);
  margin: var(--pl-space-1) 0 0;
  line-height: 1.5;
}
.bbox-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--pl-space-1);
  font-size: var(--pl-text-sm);
  color: var(--pl-text-2);
}
.del-btn {
  width: 100%;
}
.multi-banner {
  background: var(--pl-accent-soft);
  border: 1px solid var(--pl-border-light);
  border-radius: var(--pl-radius-md);
  padding: var(--pl-space-2);
}
.cell-list {
  display: flex;
  flex-direction: column;
  gap: var(--pl-space-1);
  margin: var(--pl-space-2) 0;
}
.cell-item {
  font-size: var(--pl-text-sm);
  padding: var(--pl-space-1) var(--pl-space-2);
  border: 1px solid var(--pl-border);
  border-radius: var(--pl-radius-sm);
  cursor: pointer;
  transition: border-color var(--pl-transition), background var(--pl-transition);
}
.cell-item:hover {
  border-color: var(--pl-text-4);
}
.cell-item.active {
  border-color: var(--pl-danger);
  background: rgba(245, 108, 108, 0.08);
}
.cell-meta {
  margin-left: var(--pl-space-2);
  color: var(--pl-text-3);
  font-size: var(--pl-text-xs);
}
.cell-type {
  width: 100%;
  margin-top: var(--pl-space-2);
}
.cell-text {
  margin-top: var(--pl-space-2);
}
</style>

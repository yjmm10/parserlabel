<script setup lang="ts">
import { useTaskStore } from '@/stores/task'
import { useUiStore } from '@/stores/ui'
import { useHistory } from '@/composables/useHistory'
import { TASKS } from '@/types/enums'
import {
  ArrowLeft,
  ArrowRight,
  Back,
  Right,
  Minus,
  Plus,
  Refresh,
  QuestionFilled,
} from '@element-plus/icons-vue'

const task = useTaskStore()
const ui = useUiStore()
const { canUndo, canRedo, undo, redo } = useHistory()

defineProps<{
  pageIdx: number
  pageCount: number
}>()
const emit = defineEmits<{
  prev: []
  next: []
  help: []
  fit: []
  zoomIn: []
  zoomOut: []
  resetZoom: []
}>()

function pickColor(c: string): string {
  // Element Plus type → tag type
  return c || 'primary'
}
</script>

<template>
  <div class="toolbar">
    <div class="group tasks">
      <button
        v-for="t in TASKS"
        :key="t.type"
        class="task-btn"
        :class="{ active: task.active === t.type }"
        :title="`${t.label}（${t.hotkey}）`"
        @click="task.setActive(t.type)"
      >
        <el-tag :type="pickColor(t.color) as any" size="small" effect="plain">{{ t.hotkey }}</el-tag>
        <span>{{ t.label }}</span>
      </button>
    </div>

    <div class="group">
      <el-button-group>
        <el-button :icon="Back" :disabled="!canUndo" title="撤销 (Ctrl+Z)" @click="undo" />
        <el-button :icon="Right" :disabled="!canRedo" title="重做 (Ctrl+Shift+Z)" @click="redo" />
      </el-button-group>
    </div>

    <div class="group">
      <el-button-group>
        <el-button :icon="ArrowLeft" :disabled="pageIdx <= 0" title="上一页" @click="emit('prev')" />
        <span class="page-indicator">{{ pageIdx + 1 }} / {{ pageCount }}</span>
        <el-button
          :icon="ArrowRight"
          :disabled="pageIdx >= pageCount - 1"
          title="下一页"
          @click="emit('next')"
        />
      </el-button-group>
    </div>

    <div class="group">
      <el-button-group>
        <el-button :icon="Minus" title="缩小" @click="emit('zoomOut')" />
        <el-button title="重置缩放" @click="emit('resetZoom')">{{ Math.round(ui.zoom * 100) }}%</el-button>
        <el-button :icon="Plus" title="放大" @click="emit('zoomIn')" />
        <el-button :icon="Refresh" title="适应窗口" @click="emit('fit')" />
      </el-button-group>
    </div>

    <div class="spacer" />

    <div class="group">
      <el-button :icon="QuestionFilled" circle title="快捷键 (?)" @click="emit('help')" />
    </div>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: var(--pl-space-3);
  padding: var(--pl-space-2) var(--pl-space-4);
  background: var(--pl-surface);
  border-bottom: 1px solid var(--pl-border);
  flex-wrap: wrap;
}
.group {
  display: flex;
  align-items: center;
  gap: var(--pl-space-2);
}
.group + .group {
  position: relative;
  padding-left: var(--pl-space-3);
}
.group + .group::before {
  content: '';
  position: absolute;
  left: 0;
  top: 20%;
  bottom: 20%;
  width: 1px;
  background: var(--pl-border);
}
.tasks {
  gap: var(--pl-space-1);
}
.task-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--pl-space-1);
  border: 1px solid transparent;
  background: var(--pl-surface-2);
  border-radius: var(--pl-radius-md);
  padding: var(--pl-space-1) var(--pl-space-2);
  cursor: pointer;
  font-size: var(--pl-text-base);
  color: var(--pl-text-2);
  transition: all var(--pl-transition);
}
.task-btn:hover {
  background: var(--pl-surface-3);
  color: var(--pl-text-1);
}
.task-btn.active {
  background: var(--pl-accent);
  color: #fff;
  border-color: var(--pl-accent);
}
.task-btn.active :deep(.el-tag) {
  --el-tag-bg-color: rgba(255, 255, 255, 0.25);
  --el-tag-border-color: transparent;
  --el-tag-text-color: #fff;
}
.spacer {
  flex: 1;
}
.page-indicator {
  display: inline-flex;
  align-items: center;
  padding: 0 var(--pl-space-3);
  font-size: var(--pl-text-base);
  color: var(--pl-text-2);
  border: 1px solid var(--pl-border);
  border-left: none;
  border-right: none;
  height: var(--el-component-size, 32px);
}
</style>

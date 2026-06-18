<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDocumentStore } from '@/stores/document'
import { useUiStore } from '@/stores/ui'
import { db } from '@/db/dexie'
import { QuestionFilled } from '@element-plus/icons-vue'

const route = useRoute()
const router = useRouter()
const documentStore = useDocumentStore()
const ui = useUiStore()

const docName = ref('')
const projName = ref('')
const pageCount = ref(0)

const docId = computed(() => route.params.docId as string | undefined)
const pageIdx = computed(() => Number(route.params.pageIdx ?? 0) || 0)
const isDocView = computed(() => route.name === 'annotate' || route.name === 'review')
const isReview = computed(() => route.name === 'review')

async function loadContext(id: string | undefined) {
  if (!id) {
    docName.value = ''
    projName.value = ''
    pageCount.value = 0
    return
  }
  const doc = await documentStore.get(id)
  if (!doc) return
  docName.value = doc.name
  pageCount.value = doc.pageCount
  const proj = await db.projects.get(doc.projectId)
  projName.value = proj?.name ?? '项目'
}

watch(docId, (id) => loadContext(id), { immediate: true })

function goProjects() {
  router.push('/projects')
}
</script>

<template>
  <header class="app-header">
    <div class="brand" @click="goProjects">
      <span class="brand-mark">PL</span>
      <span class="brand-name">ParserLabel</span>
    </div>

    <nav class="crumbs">
      <span class="crumb clickable" @click="goProjects">项目</span>
      <template v-if="isDocView">
        <span class="sep">›</span>
        <span class="crumb" :title="projName">{{ projName || '…' }}</span>
        <span class="sep">›</span>
        <span class="crumb" :title="docName">{{ docName || '…' }}</span>
        <span class="sep">›</span>
        <span class="crumb">第 {{ pageIdx + 1 }} / {{ pageCount || '?' }} 页</span>
        <span v-if="isReview" class="badge">可视化</span>
        <span v-else class="badge annotate">标注</span>
      </template>
    </nav>

    <div class="actions">
      <el-button text size="small" :icon="QuestionFilled" title="快捷键 (?)" @click="ui.toggleShortcutHelp()">
        快捷键
      </el-button>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  height: var(--pl-header-h);
  background: var(--pl-header);
  color: var(--pl-header-fg);
  display: flex;
  align-items: center;
  padding: 0 var(--pl-space-4);
  gap: var(--pl-space-4);
  flex-shrink: 0;
  box-shadow: var(--pl-shadow-sm);
  z-index: 10;
}
.brand {
  display: flex;
  align-items: center;
  gap: var(--pl-space-2);
  cursor: pointer;
  user-select: none;
}
.brand-mark {
  width: 26px;
  height: 26px;
  border-radius: var(--pl-radius-md);
  background: var(--pl-accent);
  color: #fff;
  font-size: var(--pl-text-sm);
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.brand-name {
  color: var(--pl-header-fg-strong);
  font-weight: 600;
  font-size: var(--pl-text-lg);
}
.crumbs {
  display: flex;
  align-items: center;
  gap: var(--pl-space-2);
  font-size: var(--pl-text-base);
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}
.crumb {
  color: var(--pl-header-fg);
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.crumb.clickable {
  cursor: pointer;
}
.crumb.clickable:hover {
  color: var(--pl-header-fg-strong);
}
.sep {
  color: var(--pl-text-4);
}
.badge {
  margin-left: var(--pl-space-2);
  font-size: var(--pl-text-xs);
  padding: 1px 8px;
  border-radius: var(--pl-radius-sm);
  background: var(--pl-accent-soft);
  color: var(--pl-accent-hover);
}
.badge.annotate {
  background: rgba(103, 194, 58, 0.18);
  color: var(--pl-success);
}
.actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: var(--pl-space-2);
}
.actions :deep(.el-button) {
  color: var(--pl-header-fg);
}
.actions :deep(.el-button:hover) {
  color: var(--pl-header-fg-strong);
}
</style>

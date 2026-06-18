<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDocumentStore } from '@/stores/document'
import { getImageBlob } from '@/db/dexie'
import type { Page } from '@/types/models'

const props = defineProps<{ docId: string; activeIdx: number; renderScale: number }>()
const emit = defineEmits<{ select: [idx: number] }>()

const documentStore = useDocumentStore()
const pages = ref<Page[]>([])
const urls = ref<Record<number, string>>({})

const containerRef = ref<HTMLElement | null>(null)
const slotEls = new Map<HTMLElement, number>()
let io: IntersectionObserver | null = null

function revokeAll() {
  for (const idx of Object.keys(urls.value)) URL.revokeObjectURL(urls.value[+idx])
  urls.value = {}
}

async function loadThumb(p: Page) {
  if (!p.imageBlobKey) {
    console.warn('[缩略图] 页面没有图像数据:', p.pageIdx, p)
    return
  }
  if (urls.value[p.pageIdx]) {
    console.log('[缩略图] 页面已加载:', p.pageIdx)
    return
  }
  console.log('[缩略图] 加载页面缩略图:', p.pageIdx, 'imageBlobKey:', p.imageBlobKey)
  const blob = await getImageBlob(p.imageBlobKey)
  if (blob && !urls.value[p.pageIdx]) {
    urls.value[p.pageIdx] = URL.createObjectURL(blob)
    console.log('[缩略图] 页面加载成功:', p.pageIdx)
  } else {
    console.error('[缩略图] 页面加载失败:', p.pageIdx)
  }
}

function setSlotEl(el: Element | unknown, idx: number) {
  const node = el as HTMLElement | null
  if (!node || !io) return
  slotEls.set(node, idx)
  io.observe(node)
}

async function load() {
  console.log('[缩略图] 加载缩略图列表，文档ID:', props.docId)
  revokeAll()
  slotEls.clear()
  pages.value = await documentStore.getPages(props.docId)
  console.log('[缩略图] 获取到页面数量:', pages.value.length)
  await nextTick()
  // 当前页一定加载（即使不在视口），并滚入视图。
  ensureActive()
}

function ensureActive() {
  const p = pages.value.find((x) => x.pageIdx === props.activeIdx)
  if (p) void loadThumb(p)
  const el = [...slotEls.entries()].find(([, idx]) => idx === props.activeIdx)?.[0]
  el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

onMounted(async () => {
  io = new IntersectionObserver(
    (entries) => {
      for (const ent of entries) {
        if (!ent.isIntersecting) continue
        const idx = slotEls.get(ent.target as HTMLElement)
        if (idx == null) continue
        const p = pages.value.find((x) => x.pageIdx === idx)
        if (p) void loadThumb(p)
      }
    },
    { root: containerRef.value, rootMargin: '300px 0px' },
  )
  await load()
})

watch(
  () => props.docId,
  () => load(),
)
watch(
  () => props.activeIdx,
  () => ensureActive(),
)

onBeforeUnmount(() => {
  io?.disconnect()
  io = null
  revokeAll()
})
</script>

<template>
  <div ref="containerRef" class="thumbs">
    <div
      v-for="p in pages"
      :key="p.id"
      class="thumb"
      :class="{ active: p.pageIdx === activeIdx }"
      :ref="(el) => setSlotEl(el, p.pageIdx)"
      @click="emit('select', p.pageIdx)"
    >
      <img v-if="urls[p.pageIdx]" :src="urls[p.pageIdx]" :alt="`第 ${p.pageIdx + 1} 页`" />
      <div v-else class="thumb-ph">P{{ p.pageIdx + 1 }}</div>
      <span class="thumb-label">{{ p.pageIdx + 1 }}</span>
    </div>
  </div>
</template>

<style scoped>
.thumbs {
  width: 100%;
  height: 100%;
  background: var(--pl-surface);
  border-right: 1px solid var(--pl-border);
  overflow-y: auto; /* 只有缩略图列表可以滚动 */
  overflow-x: hidden;
  padding: var(--pl-space-2);
  display: flex;
  flex-direction: column;
  gap: var(--pl-space-1);
  flex: 1; /* 填充父容器 */
  min-height: 0; /* 确保flex子元素正确收缩 */
}
.thumb {
  position: relative;
  border: 1px solid transparent;
  border-radius: var(--pl-radius-sm);
  cursor: pointer;
  overflow: hidden;
  background: var(--pl-surface-2);
  transition: border-color var(--pl-transition), box-shadow var(--pl-transition);
  /* 缩略图应该小巧，用于快速导航 */
  max-height: 100px;
  flex-shrink: 0;
  min-height: 60px;
}
.thumb:hover {
  border-color: var(--pl-border);
  box-shadow: var(--pl-shadow-sm);
}
.thumb.active {
  border-color: var(--pl-accent);
  box-shadow: 0 0 0 2px var(--pl-accent-soft);
}
.thumb img {
  width: 100%;
  height: auto;
  max-height: 100px;
  object-fit: contain;
  display: block;
  /* 确保缩略图小巧清晰 */
}
.thumb-ph {
  min-height: 60px;
  max-height: 100px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--pl-text-3);
  font-size: var(--pl-text-xs);
  font-weight: 500;
}
.thumb-label {
  position: absolute;
  bottom: var(--pl-space-1);
  right: var(--pl-space-1);
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: var(--pl-text-xs);
  padding: 1px var(--pl-space-1);
  border-radius: var(--pl-radius-sm);
}
</style>

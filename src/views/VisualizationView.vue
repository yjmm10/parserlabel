<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { db, getImageBlob } from '@/db/dexie'
import { useDocumentStore } from '@/stores/document'
import { useProjectConfigStore } from '@/stores/projectConfig'
import type { Element, Page } from '@/types/models'
import { readingOrderPath, progressivePathSvgSegments } from '@/utils/readingConnectors'

const route = useRoute()
const router = useRouter()
const documentStore = useDocumentStore()
const projectConfig = useProjectConfigStore()

const docId = computed(() => String(route.params.docId))
const pageIdx = computed(() => Number(route.params.pageIdx ?? 0) || 0)

const page = ref<Page | null>(null)
const imgUrl = ref('')
const elements = ref<Element[]>([])
const pageCount = ref(1)
const imgLoaded = ref(false)

const showBoxes = ref(true)
const showReading = ref(true)
const showTitles = ref(true)
const showText = ref(false)
const showConnectors = ref(true)

const readingCfg = computed(() => projectConfig.config.reading)

const readingPath = computed(() => {
  if (!showReading.value || !showConnectors.value) return null
  return readingOrderPath(elements.value)
})

const readingPathSegments = computed(() => {
  const path = readingPath.value
  const pg = page.value
  if (!path || !pg) return []
  return progressivePathSvgSegments(
    path.points,
    pg.width,
    pg.height,
    readingCfg.value.pathMinWidth,
    readingCfg.value.pathMaxWidth,
  )
})

function boxStyle(el: Element): Record<string, string> {
  const pg = page.value!
  const [x, y, x2, y2] = el.bbox
  const meta = projectConfig.classMeta(el.type)
  return {
    left: `${(x / pg.width) * 100}%`,
    top: `${(y / pg.height) * 100}%`,
    width: `${((x2 - x) / pg.width) * 100}%`,
    height: `${((y2 - y) / pg.height) * 100}%`,
    borderColor: showBoxes.value ? meta.stroke : 'transparent',
    backgroundColor: showBoxes.value ? meta.fill : 'transparent',
  }
}

function classLabel(el: Element): string {
  return projectConfig.classMeta(el.type).label
}

function titleBadgeLabel(el: Element): string {
  return el.titleLevel ? projectConfig.titleMeta(el.titleLevel).label : ''
}

function hasTopBadges(el: Element): boolean {
  return showBoxes.value || (showTitles.value && el.titleLevel != null)
}

async function load() {
  imgLoaded.value = false
  const doc = await documentStore.get(docId.value)
  pageCount.value = doc?.pageCount ?? 1
  if (doc) await projectConfig.load(doc.projectId)
  const pg = await db.pages.where('[docId+pageIdx]').equals([docId.value, pageIdx.value]).first()
  page.value = pg ?? null
  if (pg?.imageBlobKey) {
    const blob = await getImageBlob(pg.imageBlobKey)
    imgUrl.value = blob ? URL.createObjectURL(blob) : ''
  } else {
    imgUrl.value = ''
  }
  const ann = pg ? await db.pageAnnotations.get(pg.id) : undefined
  elements.value = ann?.elements ?? []
}

function onImgLoad() {
  imgLoaded.value = true
}

function gotoPage(idx: number) {
  if (idx < 0 || idx >= pageCount.value) return
  router.replace({ name: 'review', params: { docId: docId.value, pageIdx: String(idx) } })
}

onMounted(load)
watch(
  () => [route.params.docId, route.params.pageIdx] as const,
  () => load(),
)
</script>

<template>
  <div class="viz-view">
    <div class="viz-toolbar">
      <el-button-group>
        <el-button :disabled="pageIdx <= 0" @click="gotoPage(pageIdx - 1)">上一页</el-button>
        <span class="page-ind">{{ pageIdx + 1 }} / {{ pageCount }}</span>
        <el-button :disabled="pageIdx >= pageCount - 1" @click="gotoPage(pageIdx + 1)">下一页</el-button>
      </el-button-group>
      <el-checkbox v-model="showBoxes">版面框</el-checkbox>
      <el-checkbox v-model="showReading">阅读顺序</el-checkbox>
      <el-checkbox v-model="showConnectors">顺序连线</el-checkbox>
      <el-checkbox v-model="showTitles">标题层级</el-checkbox>
      <el-checkbox v-model="showText">文本</el-checkbox>
      <el-button @click="router.push({ name: 'annotate', params: { docId, pageIdx } })">返回标注</el-button>
    </div>

    <div class="viz-canvas">
      <div v-if="page" class="page-wrap" :style="{ aspectRatio: `${page.width} / ${page.height}` }">
        <img
          v-if="imgUrl"
          :src="imgUrl"
          class="page-img"
          alt="页面预览"
          @load="onImgLoad"
        />
        <div v-show="imgLoaded" class="overlay">
          <svg
            v-if="readingPathSegments.length"
            class="connectors"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <line
              v-for="(seg, i) in readingPathSegments"
              :key="'s' + i"
              :x1="seg.x1"
              :y1="seg.y1"
              :x2="seg.x2"
              :y2="seg.y2"
              class="connector-path"
              :stroke="readingCfg.pathColor"
              :stroke-width="seg.strokeWidth"
            />
          </svg>
          <template v-for="el in elements" :key="el.id">
            <div
              v-if="showBoxes || showReading || showTitles || (showText && el.text)"
              class="vbox"
              :class="{ 'vbox--ghost': !showBoxes }"
              :style="boxStyle(el)"
            >
              <div v-if="hasTopBadges(el)" class="vbadge-row">
                <span v-if="showBoxes" class="vlabel">{{ classLabel(el) }}</span>
                <span
                  v-if="showTitles && el.titleLevel"
                  class="vtitle-badge"
                  :style="{ background: projectConfig.titleMeta(el.titleLevel).stroke }"
                >
                  {{ titleBadgeLabel(el) }}
                </span>
              </div>
              <span
                v-if="showReading && el.rank != null"
                class="vrank"
                :style="{ background: readingCfg.rankBadgeColor }"
              >
                {{ el.rank }}
              </span>
              <span v-if="showText && el.text" class="vtext">{{ el.text }}</span>
            </div>
          </template>
        </div>
      </div>
      <el-empty v-else description="无页面数据" />
    </div>
  </div>
</template>

<style scoped>
.viz-view {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
}
.viz-toolbar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 16px;
  background: #fff;
  border-bottom: 1px solid var(--pl-border);
  flex-wrap: wrap;
}
.page-ind {
  padding: 0 10px;
  font-size: 13px;
}
.viz-canvas {
  flex: 1;
  overflow: auto;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding: 20px;
}
.page-wrap {
  position: relative;
  display: block;
  width: min(900px, 100%);
  max-width: 900px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.15);
  margin: 0 auto;
}
.page-img {
  display: block;
  width: 100%;
  height: auto;
}
.overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.connectors {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.connector-path {
  stroke-linecap: round;
  stroke-opacity: 0.95;
}
.vbox {
  position: absolute;
  border: 1px solid;
  box-sizing: border-box;
}
.vbox--ghost {
  border-color: transparent !important;
  background: transparent !important;
}
.vbadge-row {
  position: absolute;
  bottom: 100%;
  left: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  margin-bottom: 2px;
  max-width: max(100%, 120px);
  pointer-events: none;
}
.vlabel {
  font-size: 10px;
  background: rgba(0, 0, 0, 0.65);
  color: #fff;
  padding: 0 4px;
  border-radius: 2px;
  white-space: nowrap;
  line-height: 1.35;
}
.vtitle-badge {
  font-size: 9px;
  font-weight: bold;
  color: #fff;
  padding: 1px 4px;
  border-radius: 3px;
  line-height: 1.2;
  white-space: nowrap;
  border: 1px solid rgba(255, 255, 255, 0.85);
}
.vrank {
  position: absolute;
  top: 2px;
  left: 2px;
  z-index: 1;
  color: #fff;
  font-size: 9px;
  font-weight: bold;
  border-radius: 50%;
  width: 14px;
  height: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}
.vtext {
  position: absolute;
  bottom: 2px;
  left: 2px;
  right: 2px;
  font-size: 9px;
  color: #303133;
  background: rgba(255, 255, 255, 0.8);
  padding: 0 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

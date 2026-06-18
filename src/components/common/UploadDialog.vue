<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { UploadFilled } from '@element-plus/icons-vue'
import type { UploadFile } from 'element-plus'
import { ingestPdf } from '@/composables/usePdfRender'
import { useDocumentStore } from '@/stores/document'

const props = defineProps<{ projectId: string; modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [v: boolean]; done: [] }>()

const documentStore = useDocumentStore()

const scale = ref(2)
const files = ref<File[]>([])
const ingesting = ref(false)
const progress = ref({ current: 0, total: 0, fileName: '' })

function onFileChange(uploadFile: UploadFile) {
  const f = uploadFile.raw
  if (f && f.type === 'application/pdf') files.value.push(f)
}

function removeFile(idx: number) {
  files.value.splice(idx, 1)
}

async function confirm() {
  if (files.value.length === 0) {
    ElMessage.warning('请先选择 PDF 文件')
    return
  }
  if (!(scale.value > 0)) {
    ElMessage.warning('渲染缩放必须大于 0')
    return
  }
  ingesting.value = true
  try {
    for (const file of files.value) {
      progress.value.fileName = file.name
      const result = await ingestPdf(file, {
        projectId: props.projectId,
        scale: scale.value,
        onProgress: (current, total) => {
          progress.value = { current, total, fileName: file.name }
        },
      })
      await documentStore.add(result.document)
      await documentStore.putPages(result.pages)
    }
    ElMessage.success(`已导入 ${files.value.length} 份文档`)
    files.value = []
    emit('done')
    emit('update:modelValue', false)
  } catch (e) {
    console.error(e)
    ElMessage.error('导入失败：' + (e as Error).message)
  } finally {
    ingesting.value = false
    progress.value = { current: 0, total: 0, fileName: '' }
  }
}

function close() {
  if (ingesting.value) return
  emit('update:modelValue', false)
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    title="上传 PDF 文档"
    width="560px"
    :close-on-click-modal="false"
    @update:model-value="close"
  >
    <el-upload
      drag
      multiple
      accept="application/pdf"
      :auto-upload="false"
      :show-file-list="false"
      :on-change="onFileChange"
    >
      <el-icon class="el-icon--upload"><UploadFilled /></el-icon>
      <div class="el-upload__text">将 PDF 拖到此处，或<em>点击选择</em></div>
    </el-upload>

    <div v-if="files.length" class="file-list">
      <div v-for="(f, i) in files" :key="i" class="file-item">
        <span class="file-name">{{ f.name }}</span>
        <el-button text size="small" :disabled="ingesting" @click="removeFile(i)">移除</el-button>
      </div>
    </div>

    <div class="scale-row">
      <span>渲染缩放（图片清晰度）</span>
      <el-input-number v-model="scale" :min="1" :max="4" :step="0.5" :disabled="ingesting" />
      <span class="hint">默认 2；越大越清晰、越占空间</span>
    </div>

    <el-progress
      v-if="ingesting"
      :percentage="progress.total ? Math.round((progress.current / progress.total) * 100) : 0"
      :status="ingesting ? undefined : 'success'"
    />
    <p v-if="ingesting" class="prog-text">
      正在渲染「{{ progress.fileName }}」第 {{ progress.current }} / {{ progress.total }} 页
    </p>

    <template #footer>
      <el-button @click="close" :disabled="ingesting">取消</el-button>
      <el-button type="primary" :loading="ingesting" @click="confirm">导入</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.file-list {
  margin-top: 12px;
  max-height: 160px;
  overflow: auto;
}
.file-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 4px;
  border-bottom: 1px solid var(--pl-border);
}
.file-name {
  font-size: 13px;
}
.scale-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 16px 0 8px;
  font-size: 13px;
}
.scale-row .hint {
  color: #909399;
  font-size: 12px;
}
.prog-text {
  font-size: 12px;
  color: #606266;
  margin: 8px 0 0;
}
</style>

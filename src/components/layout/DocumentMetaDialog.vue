<script setup lang="ts">
import { ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useDocumentStore } from '@/stores/document'
import type { DocCategory, Language, ColumnMode, DocStatus } from '@/types/enums'
import type { Document } from '@/types/models'

const props = defineProps<{ modelValue: boolean; doc: Document | null }>()
const emit = defineEmits<{ 'update:modelValue': [v: boolean] }>()

const documentStore = useDocumentStore()

const columnMode = ref<ColumnMode>('single')
const language = ref<Language>('zh')
const category = ref<DocCategory>('paper')
const status = ref<DocStatus>('pending')

watch(
  () => props.doc,
  (d) => {
    if (!d) return
    columnMode.value = d.meta.columnMode
    language.value = d.meta.language
    category.value = d.meta.category
    status.value = d.status
  },
  { immediate: true },
)

async function save() {
  if (!props.doc) return
  await documentStore.updateMeta(props.doc.id, {
    columnMode: columnMode.value,
    language: language.value,
    category: category.value,
  })
  await documentStore.updateStatus(props.doc.id, status.value)
  ElMessage.success('已保存文档信息')
  emit('update:modelValue', false)
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    title="文档信息"
    width="480px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-form label-width="90px" v-if="doc">
      <el-form-item label="栏数">
        <el-radio-group v-model="columnMode">
          <el-radio value="single">单栏</el-radio>
          <el-radio value="double">双栏</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="语言">
        <el-select v-model="language">
          <el-option label="中文" value="zh" />
          <el-option label="英文" value="en" />
          <el-option label="混合" value="mixed" />
          <el-option label="其他" value="other" />
        </el-select>
      </el-form-item>
      <el-form-item label="类别">
        <el-select v-model="category">
          <el-option label="论文" value="paper" />
          <el-option label="杂志" value="magazine" />
          <el-option label="报告" value="report" />
          <el-option label="文章" value="article" />
          <el-option label="书籍" value="book" />
          <el-option label="其他" value="other" />
        </el-select>
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="status">
          <el-option label="待标注" value="pending" />
          <el-option label="进行中" value="in_progress" />
          <el-option label="已完成" value="done" />
          <el-option label="已审核" value="reviewed" />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>

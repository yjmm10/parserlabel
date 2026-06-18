<script setup lang="ts">
import { TASKS } from '@/types/enums'

defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [v: boolean] }>()

const globalShortcuts: [string, string][] = [
  ['F1 – F6', '切换标注任务'],
  ['Ctrl + Z / Ctrl + Shift + Z', '撤销 / 重做'],
  ['PageUp / PageDown', '上一页 / 下一页'],
  ['Delete', 'F1 删除版面框；F4 删除细粒度框（其他任务无效）'],
  ['Esc', '取消选中'],
  ['页面外拖拽', '平移画布（任意任务）'],
  ['空格 + 拖动', '平移画布'],
  ['滚轮', '缩放画布（以指针为中心）'],
  ['?', '显示/隐藏本帮助'],
]

const layoutShortcuts: [string, string][] = [
  ['页面内拖拽', '绘制新元素框（靠近参考线时显示吸附建议）'],
  ['Alt + 拖拽绘制', '绘制时临时禁用智能吸附'],
  ['拖动 / 缩放框', '靠近参考线时显示吸附建议（不强制对齐）'],
  ['Alt + 拖动 / 缩放', '调整时隐藏吸附建议线'],
  ['页面外拖拽', '平移画布'],
  ['1 – 9', '为选中元素设类别（按项目配置中绑定的快捷键）'],
  ['点击框', '选中'],
  ['拖动框 / 控点', '移动 / 缩放'],
  ['Delete', '删除选中版面框'],
]

const readingShortcuts: [string, string][] = [
  ['F2 / R', '进入阅读顺序任务'],
  ['框内拖拽到目标框', '调整顺序（拖拽时显示序号）'],
  ['双击框体', '编辑阅读顺序序号'],
  ['1', '自动几何排序'],
]

const titleShortcuts: [string, string][] = [
  ['F3', '进入标题层级任务'],
  ['框内拖拽', '将层级转移到目标框（拖拽时显示层级）'],
  ['1 – 9', '按项目配置层级顺序设层级（自上而下）'],
  ['~', '清除标题层级'],
]

const tableShortcuts: [string, string][] = [
  ['F4', '进入表格单元格任务'],
  ['选中容器后拖拽', '在 table/image 等容器内绘制细粒度框'],
  ['Alt + 拖拽绘制', '绘制时临时禁用智能吸附'],
  ['选中单元格后拖动 / 控点', '移动 / 缩放（限容器内，逻辑同版式检测）'],
  ['Alt + 拖动 / 缩放', '调整时隐藏吸附建议线'],
  ['1 – 9', '为选中细粒度框设类别（按项目配置中绑定的快捷键）'],
  ['Delete', '删除选中细粒度框'],
]

const crosspageShortcuts: [string, string][] = [
  ['F6', '进入跨页任务'],
  ['框内拖拽到目标框', '建立跨页续接'],
]

const ocrShortcuts: [string, string][] = [
  ['F5', '进入文本识别任务'],
  ['双击框体', '编辑 OCR 文本'],
]
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    title="快捷键"
    width="580px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="task-legend">
      <el-tag v-for="t in TASKS" :key="t.type" :type="(t.color || 'primary') as any" size="small">
        {{ t.hotkey }} · {{ t.label }}
      </el-tag>
    </div>

    <h4>通用</h4>
    <table>
      <tbody>
        <tr v-for="(r, i) in globalShortcuts" :key="'g' + i">
          <td><kbd>{{ r[0] }}</kbd></td>
          <td>{{ r[1] }}</td>
        </tr>
      </tbody>
    </table>

    <h4>版面检测（F1）</h4>
    <table>
      <tbody>
        <tr v-for="(r, i) in layoutShortcuts" :key="'l' + i">
          <td><kbd>{{ r[0] }}</kbd></td>
          <td>{{ r[1] }}</td>
        </tr>
      </tbody>
    </table>

    <h4>阅读顺序（F2）</h4>
    <table>
      <tbody>
        <tr v-for="(r, i) in readingShortcuts" :key="'r' + i">
          <td><kbd>{{ r[0] }}</kbd></td>
          <td>{{ r[1] }}</td>
        </tr>
      </tbody>
    </table>

    <h4>标题层级（F3）</h4>
    <table>
      <tbody>
        <tr v-for="(r, i) in titleShortcuts" :key="'t' + i">
          <td><kbd>{{ r[0] }}</kbd></td>
          <td>{{ r[1] }}</td>
        </tr>
      </tbody>
    </table>

    <h4>表格单元格（F4）</h4>
    <table>
      <tbody>
        <tr v-for="(r, i) in tableShortcuts" :key="'tb' + i">
          <td><kbd>{{ r[0] }}</kbd></td>
          <td>{{ r[1] }}</td>
        </tr>
      </tbody>
    </table>

    <h4>文本识别（F5）</h4>
    <table>
      <tbody>
        <tr v-for="(r, i) in ocrShortcuts" :key="'o' + i">
          <td><kbd>{{ r[0] }}</kbd></td>
          <td>{{ r[1] }}</td>
        </tr>
      </tbody>
    </table>

    <h4>跨页（F6）</h4>
    <table>
      <tbody>
        <tr v-for="(r, i) in crosspageShortcuts" :key="'cp' + i">
          <td><kbd>{{ r[0] }}</kbd></td>
          <td>{{ r[1] }}</td>
        </tr>
      </tbody>
    </table>

    <p class="note">
      阅读顺序重排：拖拽或改序号时，仅 [起点,终点] 区间内重分配 rank，区间外元素序号不变；交换相邻 a,b 时 c,d,e 保持原序号与相对顺序。
    </p>
  </el-dialog>
</template>

<style scoped>
.task-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
h4 {
  margin: 14px 0 6px;
  font-size: 14px;
}
table {
  width: 100%;
  border-collapse: collapse;
}
td {
  padding: 4px 6px;
  font-size: 13px;
  border-bottom: 1px solid #f0f0f0;
}
td:first-child {
  width: 220px;
}
kbd {
  background: #f5f5f5;
  border: 1px solid #d9d9d9;
  border-radius: 3px;
  padding: 1px 6px;
  font-family: monospace;
  font-size: 12px;
}
.note {
  margin-top: 12px;
  font-size: 12px;
  color: #909399;
}
</style>

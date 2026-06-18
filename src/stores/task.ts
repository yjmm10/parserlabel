import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { TaskType } from '@/types/enums'

/** 当前激活的标注任务（决定画布交互行为与快捷键作用域）。 */
export const useTaskStore = defineStore('task', () => {
  const active = ref<TaskType>('layout')
  /** 标题任务：仅显示已设层级的元素（隐藏无 titleLevel 的框）。 */
  const titleOnlyMode = ref(true)

  function setActive(task: TaskType) {
    active.value = task
  }

  function setTitleOnlyMode(v: boolean) {
    titleOnlyMode.value = v
  }

  return { active, titleOnlyMode, setActive, setTitleOnlyMode }
})

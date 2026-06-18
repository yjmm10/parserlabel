import { computed } from 'vue'
import { useAnnotationStore } from '@/stores/annotation'

/** 撤销/重做的薄封装，供工具栏与快捷键复用。真相源在 annotation store 的 past/future 栈。 */
export function useHistory() {
  const store = useAnnotationStore()

  const canUndo = computed(() => store.canUndo)
  const canRedo = computed(() => store.canRedo)

  function undo() {
    store.undo()
  }
  function redo() {
    store.redo()
  }

  return { canUndo, canRedo, undo, redo }
}

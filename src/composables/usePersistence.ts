import { onBeforeUnmount, watch } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { useAnnotationStore } from '@/stores/annotation'

/**
 * 自动持久化：深监听当前页元素，1.5s 防抖写入 Dexie。
 * - 换页前应调用 forceSave() 立即落盘当前页。
 * - beforeunload 尽力保存（异步可能未完成，依赖日常防抖兜底）。
 */
export function usePersistence() {
  const store = useAnnotationStore()

  const flush = useDebounceFn(async () => {
    if (store.dirty) await store.saveCurrentPage()
  }, 1500)

  const stopWatch = watch(
    () => store.dirty,
    (dirty) => {
      if (dirty) flush()
    },
  )

  async function forceSave() {
    // 取消防抖，立即落盘。
    await store.saveCurrentPage()
  }

  function onBeforeUnload() {
    void store.saveCurrentPage()
  }
  window.addEventListener('beforeunload', onBeforeUnload)

  onBeforeUnmount(() => {
    stopWatch()
    window.removeEventListener('beforeunload', onBeforeUnload)
  })

  return { forceSave, flush }
}

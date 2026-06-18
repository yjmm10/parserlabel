import { watch } from 'vue'
import { useAnnotationStore } from '@/stores/annotation'
import { useTaskStore } from '@/stores/task'
import { useProjectConfigStore } from '@/stores/projectConfig'
import type { TaskType } from '@/types/enums'
import { isDenseRanks } from '@/utils/readingOrder'

/**
 * 切换标注任务时自动推断（阅读顺序 / 标题层级）。
 * @param doubleColumn 文档是否为双栏
 */
export function useTaskAutoInfer(doubleColumn: () => boolean) {
  const annotation = useAnnotationStore()
  const task = useTaskStore()
  const projectConfig = useProjectConfigStore()

  function runAutoInfer(t: TaskType) {
    if (!annotation.loaded || annotation.elements.length === 0) return

    switch (t) {
      case 'reading': {
        const hasRanked = annotation.elements.some((e) => e.rank != null)
        if (!hasRanked || !isDenseRanks(annotation.elements)) {
          annotation.autoAssignRanks(doubleColumn())
        }
        break
      }
      case 'title': {
        const hasTitles = annotation.elements.some((e) => e.type === 'title')
        if (hasTitles) {
          annotation.autoInferTitleLevels(
            projectConfig.config.title.levels.map((l) => l.level),
          )
        }
        break
      }
      default:
        break
    }
  }

  watch(
    () => [task.active, annotation.loaded, annotation.page?.id] as const,
    ([t, loaded]) => {
      if (loaded) runAutoInfer(t)
    },
  )
}

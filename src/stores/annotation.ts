import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { BBox, Element, Page } from '@/types/models'
import type { TitleLevel, CrossPageKind } from '@/types/enums'
import { db } from '@/db/dexie'
import { SCHEMA_VERSION } from '@/types/models'
import { now } from '@/utils/id'
import { denseRerank, geometricReadingOrder, maxRank, reorderByMove, reorderBySwap, compactRanksAfterRemove, assignRankAt } from '@/utils'
import { inferTitleLevels } from '@/utils/titleInference'
import type { TableCell } from '@/types/models'
import { genId } from '@/utils/id'

/** 命令（命令模式撤销/重做）。do() 已在 record 前执行过；undo() 回滚。 */
export interface Command {
  label: string
  do: () => void
  undo: () => void
}

const HISTORY_LIMIT = 200

export const useAnnotationStore = defineStore('annotation', () => {
  const docId = ref<string | null>(null)
  const pageIdx = ref(0)
  const page = ref<Page | null>(null)
  const elements = ref<Element[]>([])
  const selectedId = ref<string | null>(null)
  const selectedIds = ref<string[]>([])
  const selectedTableCellId = ref<string | null>(null)
  const hoveredId = ref<string | null>(null)
  const renderScale = ref(2)
  const dirty = ref(false)
  const loaded = ref(false)

  const past = ref<Command[]>([])
  const future = ref<Command[]>([])

  // ---- getters ----
  const selectedElement = computed(
    () => elements.value.find((e) => e.id === selectedId.value) ?? null,
  )
  const selectedTableCell = computed(() => {
    const el = selectedElement.value
    if (!el?.cells || !selectedTableCellId.value) return null
    return el.cells.find((c) => c.id === selectedTableCellId.value) ?? null
  })
  const rankedElements = computed(() =>
    elements.value.filter((e) => e.rank != null).sort((a, b) => a.rank! - b.rank!),
  )
  const canUndo = computed(() => past.value.length > 0)
  const canRedo = computed(() => future.value.length > 0)
  const isMultiSelected = computed(() => selectedIds.value.length > 1)

  // ---- history ----
  /** 执行并记录命令（do 由命令自身完成）。 */
  function execute(cmd: Command) {
    cmd.do()
    record(cmd)
  }

  /** 记录一条「已执行」的命令（用于拖拽实时变更后落定）。 */
  function recordExecuted(cmd: Command) {
    cmd.do()
    record(cmd)
  }

  /** 记录一条「已执行」的命令（do 由调用方自行完成时使用）。 */
  function record(cmd: Command) {
    past.value.push(cmd)
    if (past.value.length > HISTORY_LIMIT) past.value.shift()
    future.value = []
    dirty.value = true
  }

  function undo(): string | null {
    const cmd = past.value.pop()
    if (!cmd) return null
    cmd.undo()
    future.value.push(cmd)
    dirty.value = true
    return cmd.label
  }

  function redo(): string | null {
    const cmd = future.value.pop()
    if (!cmd) return null
    cmd.do()
    past.value.push(cmd)
    dirty.value = true
    return cmd.label
  }

  function clearHistory() {
    past.value = []
    future.value = []
  }

  // ---- element helpers ----
  function findEl(id: string): Element | undefined {
    return elements.value.find((e) => e.id === id)
  }
  function touch(el: Element) {
    el.updatedAt = now()
  }

  // ---- mutators ----
  function addElement(el: Element) {
    const nextRank = maxRank(elements.value) + 1
    const withRank = { ...el, rank: nextRank }
    execute({
      label: '新增元素',
      do: () => {
        elements.value.push(withRank)
        selectedId.value = withRank.id
      },
      undo: () => {
        elements.value = elements.value.filter((e) => e.id !== withRank.id)
        if (selectedId.value === withRank.id) selectedId.value = null
      },
    })
  }

  function removeElement(id: string) {
    const idx = elements.value.findIndex((e) => e.id === id)
    if (idx === -1) return
    const el = elements.value[idx]
    const compact =
      el.rank != null ? compactRanksAfterRemove(elements.value, el.rank) : new Map<string, number>()
    const oldRanks = new Map<string, number | null>()
    for (const e of elements.value) oldRanks.set(e.id, e.rank)

    execute({
      label: '删除元素',
      do: () => {
        elements.value = elements.value.filter((e) => e.id !== id)
        if (selectedId.value === id) selectedId.value = null
        selectedIds.value = selectedIds.value.filter((x) => x !== id)
        for (const [cid, r] of compact) {
          const c = findEl(cid)
          if (c) {
            c.rank = r
            touch(c)
          }
        }
      },
      undo: () => {
        elements.value.splice(idx, 0, el)
        for (const [cid, r] of oldRanks) {
          const c = findEl(cid)
          if (c) c.rank = r
        }
      },
    })
  }

  function removeSelected() {
    if (selectedIds.value.length > 1) {
      bulkRemove(selectedIds.value)
    } else if (selectedId.value) {
      removeElement(selectedId.value)
    }
  }

  /** 批量修改类别（单条命令，一次重绘）。 */
  function bulkSetType(ids: string[], type: string) {
    const targets = ids.map((id) => findEl(id)).filter((e): e is Element => !!e)
    if (!targets.length) return
    const old = targets.map((el) => ({ el, type: el.type }))
    execute({
      label: `批量改类别（${targets.length}）`,
      do: () => {
        for (const o of old) {
          o.el.type = type
          touch(o.el)
        }
      },
      undo: () => {
        for (const o of old) {
          o.el.type = o.type
          touch(o.el)
        }
      },
    })
  }

  /** 批量设置标题层级（单条命令）。 */
  function bulkSetTitleLevel(ids: string[], level: TitleLevel) {
    const targets = ids.map((id) => findEl(id)).filter((e): e is Element => !!e)
    if (!targets.length) return
    const old = targets.map((el) => ({ el, level: el.titleLevel }))
    execute({
      label: `批量标题层级（${targets.length}）`,
      do: () => {
        for (const o of old) {
          o.el.titleLevel = level
          touch(o.el)
        }
      },
      undo: () => {
        for (const o of old) {
          o.el.titleLevel = o.level
          touch(o.el)
        }
      },
    })
  }

  /** 批量删除（单条命令；撤销按原索引复原）。 */
  function bulkRemove(ids: string[]) {
    const picks = ids
      .map((id) => {
        const idx = elements.value.findIndex((e) => e.id === id)
        return idx === -1 ? null : { idx, el: elements.value[idx] }
      })
      .filter((p): p is { idx: number; el: Element } => !!p)
    if (!picks.length) return
    const oldRanks = new Map<string, number | null>()
    for (const e of elements.value) oldRanks.set(e.id, e.rank)
    const removedIds = new Set(picks.map((p) => p.el.id))
    execute({
      label: `批量删除（${picks.length}）`,
      do: () => {
        elements.value = elements.value.filter((e) => !removedIds.has(e.id))
        selectedIds.value = selectedIds.value.filter((x) => !removedIds.has(x))
        selectedId.value = selectedIds.value[selectedIds.value.length - 1] ?? null
      },
      undo: () => {
        const sorted = [...picks].sort((a, b) => a.idx - b.idx)
        for (const { idx, el } of sorted) elements.value.splice(idx, 0, el)
        for (const [cid, r] of oldRanks) {
          const c = findEl(cid)
          if (c) c.rank = r
        }
      },
    })
  }

  function setElementType(id: string, type: string) {
    const el = findEl(id)
    if (!el) return
    const oldType = el.type
    execute({
      label: '修改类别',
      do: () => {
        el.type = type
        touch(el)
      },
      undo: () => {
        el.type = oldType
        touch(el)
      },
    })
  }

  /** 实时移动/缩放 bbox（不进历史，供拖拽过程调用）。 */
  function setBboxLive(id: string, bbox: BBox) {
    const el = findEl(id)
    if (!el) return
    el.bbox = bbox
  }

  /** 拖拽结束提交一条 bbox 变更命令（old→new）。 */
  function commitMoveBbox(id: string, oldBBox: BBox, newBBox: BBox) {
    const el = findEl(id)
    if (!el) return
    if (sameBBox(oldBBox, newBBox)) return
    const next = [...newBBox] as BBox
    const prev = [...oldBBox] as BBox
    recordExecuted({
      label: '移动/缩放',
      do: () => {
        el.bbox = [...next] as BBox
        touch(el)
      },
      undo: () => {
        el.bbox = [...prev] as BBox
        touch(el)
      },
    })
  }

  function commitMoveTableCellBBox(
    containerId: string,
    cellId: string,
    oldBBox: BBox,
    newBBox: BBox,
  ) {
    const container = findEl(containerId)
    const cell = container?.cells?.find((c) => c.id === cellId)
    if (!container || !cell) return
    if (sameBBox(oldBBox, newBBox)) return
    const next = [...newBBox] as BBox
    const prev = [...oldBBox] as BBox
    recordExecuted({
      label: '移动/缩放细粒度框',
      do: () => {
        cell.bbox = [...next] as BBox
        touch(container)
      },
      undo: () => {
        cell.bbox = [...prev] as BBox
        touch(container)
      },
    })
  }

  function setTitleLevel(id: string, level: TitleLevel) {
    const el = findEl(id)
    if (!el) return
    const oldLevel = el.titleLevel
    execute({
      label: level == null ? '清除层级' : `设为 H${level}`,
      do: () => {
        el.titleLevel = level
        touch(el)
      },
      undo: () => {
        el.titleLevel = oldLevel
        touch(el)
      },
    })
  }

  function setText(id: string, text: string) {
    const el = findEl(id)
    if (!el) return
    const old = el.text
    execute({
      label: '编辑文本',
      do: () => {
        el.text = text
        touch(el)
      },
      undo: () => {
        el.text = old
        touch(el)
      },
    })
  }

  /** 阅读顺序：拖拽重排（changes 来自 reorderByMove）。 */
  function applyRankChanges(changes: Map<string, number>, label = '调整阅读顺序') {
    if (changes.size === 0) return
    const oldRanks = new Map<string, number | null>()
    for (const id of changes.keys()) {
      const el = findEl(id)
      if (el) oldRanks.set(id, el.rank)
    }
    execute({
      label,
      do: () => {
        for (const [id, r] of changes) {
          const el = findEl(id)
          if (el) {
            el.rank = r
            touch(el)
          }
        }
      },
      undo: () => {
        for (const [id, r] of oldRanks) {
          const el = findEl(id)
          if (el) {
            el.rank = r
            touch(el)
          }
        }
      },
    })
  }

  /** 阅读顺序：把 dragId 移到 targetId 位置。 */
  function reorder(dragId: string, targetId: string) {
    const changes = reorderBySwap(elements.value, dragId, targetId)
    applyRankChanges(changes)
  }

  /** 阅读顺序：插入模式（旧的实现，保留用于兼容）。 */
  function reorderInsert(dragId: string, targetId: string) {
    const changes = reorderByMove(elements.value, dragId, targetId)
    applyRankChanges(changes)
  }

  /** 阅读顺序：按几何启发式全量 auto-assign（给所有元素稠密 rank）。 */
  function autoAssignRanks(doubleColumn = false) {
    const ordered = geometricReadingOrder(elements.value, page.value?.width ?? 0, doubleColumn)
    const changes = denseRerank(ordered.map((e) => e.id))
    const oldRanks = new Map<string, number | null>()
    for (const e of elements.value) oldRanks.set(e.id, e.rank)
    // 全量赋值；只记录变化。
    const diff = new Map<string, number>()
    for (const [id, r] of changes) if (oldRanks.get(id) !== r) diff.set(id, r)
    if (diff.size === 0) return
    execute({
      label: '自动排序',
      do: () => {
        for (const [id, r] of diff) {
          const el = findEl(id)
          if (el) {
            el.rank = r
            touch(el)
          }
        }
      },
      undo: () => {
        for (const [id, r] of oldRanks) {
          const el = findEl(id)
          if (el) {
            el.rank = r
            touch(el)
          }
        }
      },
    })
  }

  /** 按数值设置阅读顺序位（1 基）。 */
  function setRankAt(id: string, targetRank: number) {
    const changes = assignRankAt(elements.value, id, targetRank)
    applyRankChanges(changes, `设为第 ${Math.round(targetRank)} 位`)
  }

  /** 给单个未排序元素追加到队尾（进入阅读顺序）。 */
  function appendToOrder(id: string) {
    const el = findEl(id)
    if (!el || el.rank != null) return
    const next = maxRank(elements.value) + 1
    execute({
      label: '加入顺序',
      do: () => {
        el.rank = next
        touch(el)
      },
      undo: () => {
        el.rank = null
        touch(el)
      },
    })
  }

  /** 从阅读顺序中移除（rank 置 null），并压缩后续 rank 保持连续。 */
  function removeFromOrder(id: string) {
    const el = findEl(id)
    if (!el || el.rank == null) return
    const oldRank = el.rank
    const compact = compactRanksAfterRemove(elements.value, oldRank)
    const oldRanks = new Map<string, number | null>()
    oldRanks.set(id, oldRank)
    for (const [cid] of compact) {
      const c = findEl(cid)
      if (c) oldRanks.set(cid, c.rank)
    }
    execute({
      label: '移出顺序',
      do: () => {
        el.rank = null
        for (const [cid, r] of compact) {
          const c = findEl(cid)
          if (c) {
            c.rank = r
            touch(c)
          }
        }
        touch(el)
      },
      undo: () => {
        for (const [cid, r] of oldRanks) {
          const c = findEl(cid)
          if (c) {
            c.rank = r
            touch(c)
          }
        }
      },
    })
  }

  /** 标题层级：按 bbox 高度启发式批量推断。 */
  function autoInferTitleLevels(levelValues?: number[]) {
    const inferred = inferTitleLevels(elements.value, levelValues)
    if (inferred.size === 0) return
    const oldLevels = new Map<string, TitleLevel>()
    for (const id of inferred.keys()) {
      const el = findEl(id)
      if (el) oldLevels.set(id, el.titleLevel)
    }
    execute({
      label: '自动推断标题层级',
      do: () => {
        for (const [id, level] of inferred) {
          const el = findEl(id)
          if (el) {
            el.type = 'title'
            el.titleLevel = level
            touch(el)
          }
        }
      },
      undo: () => {
        for (const [id, level] of oldLevels) {
          const el = findEl(id)
          if (el) {
            el.titleLevel = level
            touch(el)
          }
        }
      },
    })
  }

  /** 表格：在容器元素内新增细粒度子框。 */
  function addTableCell(containerId: string, bbox: BBox, type = 'cell') {
    const container = findEl(containerId)
    if (!container) return
    const cells = container.cells ?? []
    const row = cells.length > 0 ? Math.max(...cells.map((c) => c.row)) + 1 : 1
    const cell: TableCell = {
      id: genId('cell'),
      bbox,
      type,
      row,
      col: 1,
    }
    const oldCells = cells.map((c) => ({ ...c, bbox: [...c.bbox] as BBox }))
    execute({
      label: '新增细粒度框',
      do: () => {
        container.cells = [...(container.cells ?? []), cell]
        selectedTableCellId.value = cell.id
        touch(container)
      },
      undo: () => {
        container.cells = oldCells.length ? oldCells : undefined
        if (selectedTableCellId.value === cell.id) selectedTableCellId.value = null
        touch(container)
      },
    })
  }

  function setTableCellType(containerId: string, cellId: string, type: string) {
    const container = findEl(containerId)
    const cell = container?.cells?.find((c) => c.id === cellId)
    if (!container || !cell) return
    const old = cell.type
    execute({
      label: '修改细粒度类别',
      do: () => {
        cell.type = type
        touch(container)
      },
      undo: () => {
        cell.type = old
        touch(container)
      },
    })
  }

  function setTableCellText(tableId: string, cellId: string, text: string) {
    const table = findEl(tableId)
    const cell = table?.cells?.find((c) => c.id === cellId)
    if (!table || !cell) return
    const old = cell.text
    execute({
      label: '编辑单元格文本',
      do: () => {
        cell.text = text
        touch(table)
      },
      undo: () => {
        cell.text = old
        touch(table)
      },
    })
  }

  function removeTableCell(tableId: string, cellId: string) {
    const table = findEl(tableId)
    if (!table?.cells) return
    const idx = table.cells.findIndex((c) => c.id === cellId)
    if (idx === -1) return
    const oldCells = table.cells.map((c) => ({ ...c, bbox: [...c.bbox] as BBox }))
    execute({
      label: '删除单元格',
      do: () => {
        table.cells = table.cells!.filter((c) => c.id !== cellId)
        if (table.cells.length === 0) table.cells = undefined
        if (selectedTableCellId.value === cellId) selectedTableCellId.value = null
        touch(table)
      },
      undo: () => {
        table.cells = [...oldCells]
        touch(table)
      },
    })
  }

  function removeSelectedTableCell() {
    if (!selectedId.value || !selectedTableCellId.value) return
    removeTableCell(selectedId.value, selectedTableCellId.value)
  }

  /** 阅读顺序：把 dragId 插入/交换到 targetId 位置。 */
  function insertIntoReadingOrder(dragId: string, targetId: string) {
    if (dragId === targetId) return
    const src = findEl(dragId)
    const target = findEl(targetId)
    if (!src || !target) return

    // 如果目标未排序，无法操作
    if (target.rank == null) return

    // 如果拖拽元素未排序，使用插入模式（reorderInsert）
    if (src.rank == null) {
      console.log('[阅读顺序] 未排序元素插入到排序位置', {
        dragId,
        targetId,
        targetRank: target.rank
      })
      // 先添加到队尾
      appendToOrder(dragId)
      // 然后使用插入模式移动到目标位置
      reorderInsert(dragId, targetId)
      return
    }

    // 两者都已排序，使用交换模式
    console.log('[阅读顺序] 已排序元素交换位置', {
      dragId,
      dragRank: src.rank,
      targetId,
      targetRank: target.rank
    })
    reorder(dragId, targetId)
  }

  /** 跨页：设置 linkedTo。 */
  function setCrossPageLink(fromId: string, toId: string | null, kind: CrossPageKind = 'paragraph') {
    const el = findEl(fromId)
    if (!el) return
    const old = el.crossPage ? { ...el.crossPage } : undefined
    execute({
      label: toId ? '设置跨页链接' : '清除跨页链接',
      do: () => {
        el.crossPage = toId ? { linkedTo: toId, kind } : undefined
        touch(el)
      },
      undo: () => {
        el.crossPage = old
        touch(el)
      },
    })
  }

  function selectTableCell(cellId: string | null) {
    selectedTableCellId.value = cellId
  }

  /** F4：选中容器及其细粒度子框（单次更新，避免中间态触发画布重建）。 */
  function selectTableSubCell(containerId: string, cellId: string) {
    selectedIds.value = [containerId]
    selectedId.value = containerId
    selectedTableCellId.value = cellId
  }

  // ---- selection / hover ----
  function select(id: string | null, additive = false) {
    if (id == null) {
      selectedTableCellId.value = null
      selectedIds.value = []
      selectedId.value = null
      return
    }
    if (additive) {
      selectedTableCellId.value = null
      // Ctrl/Cmd-点击：在多选集合中切换
      const has = selectedIds.value.includes(id)
      selectedIds.value = has
        ? selectedIds.value.filter((x) => x !== id)
        : [...selectedIds.value, id]
      selectedId.value = selectedIds.value[selectedIds.value.length - 1] ?? null
      return
    }
    if (id !== selectedId.value) {
      selectedTableCellId.value = null
    }
    selectedIds.value = [id]
    selectedId.value = id
  }
  function hover(id: string | null) {
    hoveredId.value = id
  }

  // ---- persistence ----
  /** 载入某文档某页（含元素）。换页前由 usePersistence 落盘当前页。 */
  async function loadPage(dId: string, idx: number, scale: number) {
    docId.value = dId
    pageIdx.value = idx
    renderScale.value = scale
    loaded.value = false
    const pg = await db.pages.where('[docId+pageIdx]').equals([dId, idx]).first()
    page.value = pg ?? null
    if (pg) {
      const ann = await db.pageAnnotations.get(pg.id)
      elements.value = ann?.elements ?? []
    } else {
      elements.value = []
    }
    selectedId.value = null
    selectedIds.value = []
    hoveredId.value = null
    clearHistory()
    dirty.value = false
    loaded.value = true
  }

  /** 把当前页元素落盘到 Dexie。 */
  async function saveCurrentPage() {
    if (!page.value) return
    const pageId = page.value.id
    await db.pageAnnotations.put({
      pageId,
      elements: JSON.parse(JSON.stringify(elements.value)) as Element[],
      schemaVersion: SCHEMA_VERSION,
      updatedAt: now(),
    })
    dirty.value = false
  }

  function markSaved() {
    dirty.value = false
  }

  return {
    // state
    docId,
    pageIdx,
    page,
    elements,
    selectedId,
    selectedIds,
    selectedTableCellId,
    hoveredId,
    renderScale,
    dirty,
    loaded,
    past,
    future,
    // getters
    selectedElement,
    selectedTableCell,
    rankedElements,
    canUndo,
    canRedo,
    isMultiSelected,
    // history
    execute,
    record,
    undo,
    redo,
    clearHistory,
    // mutators
    addElement,
    removeElement,
    removeSelected,
    bulkSetType,
    bulkSetTitleLevel,
    bulkRemove,
    setElementType,
    setBboxLive,
    commitMoveBbox,
    commitMoveTableCellBBox,
    setTitleLevel,
    setText,
    applyRankChanges,
    reorder,
    reorderInsert,
    insertIntoReadingOrder,
    setRankAt,
    autoAssignRanks,
    autoInferTitleLevels,
    appendToOrder,
    removeFromOrder,
    addTableCell,
    setTableCellType,
    setTableCellText,
    removeTableCell,
    removeSelectedTableCell,
    selectTableCell,
    selectTableSubCell,
    setCrossPageLink,
    // selection
    select,
    hover,
    // persistence
    loadPage,
    saveCurrentPage,
    markSaved,
  }
})

function sameBBox(a: BBox, b: BBox): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]
}

import type { PortalEntry } from '../types/portal'
import { apiFetch } from '../utils/api'
import { isPathLocked, reorderedSorts } from '../utils/view'

/** Drag-and-drop reordering of entries in edit mode, shared by the list, card and tile views. */
export function useEntryReorder(entries: () => readonly PortalEntry[]) {
  const portal = usePortal()
  const toast = useToast()
  // Each rendered group owns its drag. Entries can appear in more than one group.
  const dragging = ref<string | null>(null)

  /** Whether the drag handle is shown at all. */
  const active = computed(() => portal.editMode.value && portal.canWrite.value)

  /** Why an entry cannot be dragged, or null when it can. */
  function blockedReason(entry: PortalEntry): string | null {
    if (portal.sortKey.value !== 'manual')
      return 'Sorted by a column. Click its header until the arrow disappears to reorder by hand.'
    if (isPathLocked(entry.editMode, entry.managedFields, 'sort'))
      return `The order of this entry is managed by the Ansible scope ${entry.scope ?? ''}`.trim()
    return null
  }

  function start(event: DragEvent, entry: PortalEntry) {
    if (!active.value || blockedReason(entry)) {
      event.preventDefault()
      return
    }
    dragging.value = entry.id
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      // Firefox only starts a drag when the transfer carries data.
      event.dataTransfer.setData('text/plain', entry.name)
    }
  }

  function over(event: DragEvent) {
    if (!dragging.value) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  }

  function end() {
    dragging.value = null
  }

  async function drop(target: PortalEntry) {
    const sourceId = dragging.value
    dragging.value = null
    if (!sourceId || sourceId === target.id || !active.value) return
    const rows = entries()
    const from = rows.findIndex((entry) => entry.id === sourceId)
    const to = rows.findIndex((entry) => entry.id === target.id)
    if (from < 0 || to < 0) return
    const next = [...rows]
    const [moved] = next.splice(from, 1)
    if (!moved) return
    next.splice(to, 0, moved)
    const changes = reorderedSorts(next)
    const blocked = changes
      .map((change) => rows.find((entry) => entry.id === change.id))
      .filter((entry): entry is PortalEntry => entry !== undefined && blockedReason(entry) !== null)
    if (blocked.length > 0) {
      toast.add({
        title: 'Could not reorder',
        description: `The order of ${blocked.map((entry) => entry.name).join(', ')} cannot be changed here.`,
        color: 'error',
      })
      return
    }
    try {
      // Only the order changes; an existing duplicate name or host is not new.
      for (const change of changes)
        await apiFetch(`/api/v1/entries/${change.id}`, {
          method: 'PATCH',
          body: { sort: change.sort, confirmDuplicates: true },
        })
    } catch (error) {
      toast.add({
        title: 'Could not reorder',
        description: error instanceof Error ? error.message : 'Request failed',
        color: 'error',
      })
    } finally {
      await portal.reloadEntries()
    }
  }

  return { active, blockedReason, start, over, end, drop }
}

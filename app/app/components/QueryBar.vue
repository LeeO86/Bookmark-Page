<script setup lang="ts">
import { parseQuery } from '#shared/query'
import {
  applySuggestion,
  chipKind,
  joinQueryPills,
  queryChips,
  queryPillLabel,
  splitQueryPills,
  suggestionToken,
  suggestQuery,
} from '#shared/query-chips'
import { contrastingForeground } from '#shared/theme'

const portal = usePortal()
const input = ref<HTMLInputElement | null>(null)
const highlight = ref(0)

// The query stays one string (URL, saved tabs, API). In a simple query the filter
// terms are shown as pills inside the bar and the input holds the rest (the draft).
// A typed filter becomes a pill once it is finished: space, Enter, a suggestion, or
// leaving the bar. `emitted` is the last query set here, so that only changes from
// elsewhere (sidebar, URL, command palette, Escape) split the query again.
const initial = splitQueryPills(portal.queryText.value)
const pills = ref<string[]>(initial.pills)
const draft = ref(initial.text)
let emitted: string | null = null

watch(
  () => portal.queryText.value,
  (value) => {
    if (value === emitted) return
    emitted = null
    const split = splitQueryPills(value)
    pills.value = split.pills
    draft.value = split.text
  },
)

const parsed = computed(() => queryChips(portal.queryText.value))
const token = computed(() => suggestionToken(draft.value))
const shownPills = computed(() =>
  pills.value.map((term, index) => ({
    term,
    index,
    label: queryPillLabel(term, portal.tags.value),
    style: chipStyle(term, chipKind(term)),
  })),
)
const suggestions = computed(() =>
  suggestQuery(
    token.value,
    portal.tags.value.map((tag) => tag.label),
    portal.fields.value
      .filter((field) => field.type !== 'secret' && field.searchable)
      .map((field) => field.key),
  ),
)

watch(suggestions, (items) => {
  highlight.value = 0
  if (import.meta.client) {
    portal.suggestionsOpen.value = items.length > 0 && document.activeElement === input.value
  }
})

function chipColour(kind: string): string {
  if (kind === 'is' || kind === 'has' || kind === 'group' || kind === 'text') {
    return `var(--bp-chip-${kind})`
  }
  return 'var(--bp-chip-tag)'
}

function chipForeground(kind: string): string {
  if (kind === 'is' || kind === 'has' || kind === 'group' || kind === 'text') {
    return `var(--bp-chip-${kind}-fg)`
  }
  return 'var(--bp-chip-tag-fg)'
}

function chipStyle(text: string, kind: string): Record<string, string> {
  const background = colour(text)
  if (background) {
    return { background, color: contrastingForeground(background) }
  }
  return { background: chipColour(kind), color: chipForeground(kind) }
}

function colour(text: string): string | undefined {
  const term = text.replace(/^(?:NOT\s+|-\s*)/i, '')
  const name = term.split(':')[0]
  if (!name || !term.includes(':')) {
    return undefined
  }
  return portal.namespaces.value.find((namespace) => namespace.name === name)?.colour
}

async function update(nextPills: string[], nextDraft: string) {
  pills.value = nextPills
  draft.value = nextDraft
  const query = joinQueryPills(nextPills, nextDraft)
  if (query === portal.queryText.value) return
  emitted = query
  await portal.setQuery(query)
}

/**
 * Turn the finished filter terms of the draft into pills. An unfinished query (an open
 * quote, a trailing OR) stays as typed; a query with OR or parentheses becomes text,
 * pills included, because pills can't show its grouping.
 */
async function commit(keepSpace: boolean) {
  const query = joinQueryPills(pills.value, draft.value)
  if (!parseQuery(query).ok) {
    await update(pills.value, draft.value)
    return
  }
  const split = splitQueryPills(query)
  const text = split.simple && keepSpace && split.text ? `${split.text} ` : split.text
  await update(split.pills, text)
}

async function onInput(event: Event) {
  const field = event.target as HTMLInputElement
  // Decided before any await: later keystrokes must not be committed by this one.
  const finished = /\s$/.test(field.value) && field.selectionStart === field.value.length
  draft.value = field.value
  if (finished) {
    await commit(true)
  } else {
    await update(pills.value, field.value)
  }
  portal.suggestionsOpen.value = suggestions.value.length > 0
}

async function choose(suggestion: string) {
  draft.value = applySuggestion(draft.value, suggestion)
  await commit(true)
  portal.suggestionsOpen.value = false
  input.value?.focus()
}

async function removePill(index: number) {
  await update(
    pills.value.filter((_, item) => item !== index),
    draft.value,
  )
}

/** Backspace in an empty input turns the last pill back into text to edit. */
async function reopenLastPill(event: KeyboardEvent) {
  const field = event.target as HTMLInputElement
  if (draft.value !== '' || field.selectionEnd !== 0 || pills.value.length === 0) return
  event.preventDefault()
  const last = pills.value[pills.value.length - 1]!
  await update(pills.value.slice(0, -1), last)
  await nextTick()
  field.setSelectionRange(last.length, last.length)
}

function focusInput(event: MouseEvent) {
  if (event.target === event.currentTarget) input.value?.focus()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Backspace') {
    void reopenLastPill(event)
    return
  }
  if (event.key === 'ArrowDown' && suggestions.value.length > 0) {
    event.preventDefault()
    event.stopPropagation()
    highlight.value = (highlight.value + 1) % suggestions.value.length
    portal.suggestionsOpen.value = true
    return
  }
  if (event.key === 'ArrowUp' && suggestions.value.length > 0) {
    event.preventDefault()
    event.stopPropagation()
    highlight.value = (highlight.value - 1 + suggestions.value.length) % suggestions.value.length
    portal.suggestionsOpen.value = true
    return
  }
  if (event.key === 'Enter' && portal.suggestionsOpen.value) {
    event.preventDefault()
    event.stopPropagation()
    const suggestion = suggestions.value[highlight.value]
    if (suggestion) {
      void choose(suggestion)
    }
    return
  }
  if (event.key === 'Enter') {
    // The page still handles Enter (it opens the selected entry).
    void commit(false)
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (portal.suggestionsOpen.value) {
      portal.suggestionsOpen.value = false
      return
    }
    void portal.setQuery('')
  }
}

function onFocus() {
  portal.suggestionsOpen.value = suggestions.value.length > 0
}

function onBlur() {
  void commit(false)
  window.setTimeout(() => {
    portal.suggestionsOpen.value = false
  }, 150)
}

const emit = defineEmits<{ command: [] }>()
defineExpose({ focus: () => input.value?.focus() })
void emit
</script>

<template>
  <div
    class="query-bar relative min-w-0 flex-1 rounded-2xl border border-default bg-default px-3 py-2 shadow-sm"
    data-testid="query-bar"
    :data-query="portal.queryText.value"
  >
    <label class="sr-only" for="portal-query">Query</label>
    <div class="flex items-center gap-2">
      <div
        class="flex min-w-0 flex-1 flex-wrap items-center gap-1"
        data-testid="query-terms"
        @click="focusInput"
      >
        <span
          v-for="pill in shownPills"
          :key="`${pill.index}-${pill.term}`"
          class="inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs"
          :style="pill.style"
          :title="pill.term"
          data-testid="query-pill"
          :data-term="pill.term"
        >
          <span class="min-w-0 truncate">{{ pill.label }}</span>
          <button
            type="button"
            class="rounded px-0.5 hover:bg-inverted/20"
            :aria-label="`Remove ${pill.label}`"
            @mousedown.prevent
            @click="removePill(pill.index)"
          >
            ×
          </button>
        </span>
        <input
          id="portal-query"
          ref="input"
          data-testid="query-input"
          :value="draft"
          class="min-w-24 flex-1 bg-transparent text-base outline-none"
          :placeholder="pills.length > 0 ? '' : 'Where do you want to go?'"
          autocomplete="off"
          @input="onInput"
          @keydown="onKeydown"
          @focus="onFocus"
          @blur="onBlur"
        />
      </div>
      <button
        type="button"
        class="shrink-0 rounded-md border border-default px-2 py-0.5 text-xs text-muted"
        @click="emit('command')"
      >
        ⌘K
      </button>
      <span class="text-xs text-muted">/</span>
    </div>
    <p v-if="parsed.error" class="mt-1 text-xs text-error">{{ parsed.error.message }}</p>
    <ul
      v-if="portal.suggestionsOpen.value && suggestions.length > 0"
      class="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-md border border-default bg-elevated text-sm shadow"
    >
      <li v-for="(suggestion, index) in suggestions" :key="suggestion">
        <button
          type="button"
          class="block w-full px-2 py-1 text-left hover:bg-muted"
          :class="index === highlight ? 'bg-muted' : ''"
          @mousedown.prevent="choose(suggestion)"
        >
          {{ suggestion }}
        </button>
      </li>
    </ul>
  </div>
</template>

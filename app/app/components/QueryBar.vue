<script setup lang="ts">
import { parseQuery } from '#shared/query'
import {
  activeQueryToken,
  applySuggestion,
  chipKind,
  joinQueryPills,
  queryChips,
  queryPillLabel,
  splitQueryPills,
  suggestQuery,
} from '#shared/query-chips'
import { contrastingForeground } from '#shared/theme'

const portal = usePortal()
const input = ref<HTMLInputElement | null>(null)
const highlight = ref<number | null>(null)

// The query stays one string (URL, saved tabs, API). In a simple query the filter
// terms are shown as pills inside the bar and the input holds the rest (the draft).
// A typed filter becomes a pill once it is finished: space, Enter, a suggestion, or
// leaving the bar. `emitted` is the last query set here, so that only changes from
// elsewhere (sidebar, URL, command palette, Escape) split the query again.
const initial = splitQueryPills(portal.queryText.value)
const pills = ref<string[]>(initial.pills)
const draft = ref(initial.text)
const caret = ref(initial.text.length)
let emitted: string | null = null

watch(
  () => portal.queryText.value,
  (value) => {
    if (value === emitted) return
    emitted = null
    const split = splitQueryPills(value)
    pills.value = split.pills
    draft.value = split.text
    caret.value = split.text.length
  },
)

const parsed = computed(() => queryChips(portal.queryText.value))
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
    draft.value,
    portal.tags.value,
    portal.fields.value
      .filter((field) => field.type !== 'secret' && field.searchable)
      .map((field) => field.key),
    caret.value,
    pills.value,
  ),
)
const suggestionsVisible = computed(
  () => portal.suggestionsOpen.value && suggestions.value.length > 0,
)
const optionId = (index: number) => `portal-query-option-${index}`

watch(suggestions, (items) => {
  highlight.value = null
  if (items.length === 0) portal.suggestionsOpen.value = false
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

function update(nextPills: string[], nextDraft: string) {
  pills.value = nextPills
  draft.value = nextDraft
  const query = joinQueryPills(nextPills, nextDraft)
  if (query === portal.queryText.value) return
  emitted = query
  void portal.setQuery(query)
}

/**
 * Turn the finished filter terms of the draft into pills. An unfinished query (an open
 * quote, a trailing OR) stays as typed; a query with OR or parentheses becomes text,
 * pills included, because pills can't show its grouping.
 */
function commit(keepSpace: boolean) {
  const query = joinQueryPills(pills.value, draft.value)
  if (!parseQuery(query).ok) {
    update(pills.value, draft.value)
    return
  }
  const split = splitQueryPills(query)
  const text = split.simple && keepSpace && split.text ? `${split.text} ` : split.text
  caret.value = text.length
  update(split.pills, text)
}

function onInput(event: Event) {
  const field = event.target as HTMLInputElement
  caret.value = field.selectionStart ?? field.value.length
  const composing = (event as InputEvent).isComposing
  const finished =
    !composing && /[ \t\r\n]$/.test(field.value) && caret.value === field.value.length
  draft.value = field.value
  if (finished) {
    commit(true)
  } else {
    update(pills.value, field.value)
  }
  highlight.value = null
  portal.suggestionsOpen.value = !composing && suggestions.value.length > 0
}

function choose(suggestion: string) {
  const field = input.value
  if (!field) return
  const { end } = activeQueryToken(draft.value, caret.value)
  const tailLength = draft.value.length - end
  const completed = applySuggestion(draft.value, suggestion, caret.value)
  if (tailLength === 0) {
    draft.value = completed + ' '
    caret.value = draft.value.length
    commit(true)
  } else {
    caret.value = completed.length - tailLength
    update(pills.value, completed)
    positionCaret(field)
  }
  portal.suggestionsOpen.value = false
  highlight.value = null
}

function removePill(index: number) {
  const remaining = pills.value.filter((_, item) => item !== index)
  // An explicit leading connector belonged to the removed left operand.
  const text = remaining.length
    ? draft.value
    : draft.value.replace(/^[ \t\r\n]*(?:AND|OR)(?=[ \t\r\n()"]|$)[ \t\r\n]*/i, '')
  if (text !== draft.value) caret.value = text.length
  update(remaining, text)
  portal.suggestionsOpen.value = false
}

/** Backspace in an empty input turns the last pill back into text to edit. */
function reopenLastPill(event: KeyboardEvent) {
  const field = event.target as HTMLInputElement
  if (draft.value !== '' || field.selectionEnd !== 0 || pills.value.length === 0) return
  event.preventDefault()
  const last = pills.value[pills.value.length - 1]!
  caret.value = last.length
  update(pills.value.slice(0, -1), last)
  positionCaret(field)
}

function positionCaret(field: HTMLInputElement) {
  const text = draft.value
  const position = caret.value
  void nextTick(() => {
    if (document.activeElement === field && draft.value === text && caret.value === position) {
      field.setSelectionRange(position, position)
    }
  })
}

function focusInput(event: MouseEvent) {
  if (event.target === event.currentTarget) input.value?.focus()
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.key === 'Backspace') {
    reopenLastPill(event)
    return
  }
  if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.value.length > 0) {
    event.preventDefault()
    event.stopPropagation()
    const size = suggestions.value.length
    const step = event.key === 'ArrowDown' ? 1 : -1
    const current = suggestionsVisible.value ? highlight.value : null
    const next = current === null ? (step === 1 ? 0 : size - 1) : (current + step + size) % size
    highlight.value = next
    portal.suggestionsOpen.value = true
    void nextTick(() =>
      document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' }),
    )
    return
  }
  const field = event.target as HTMLInputElement
  if (
    (event.key === 'Tab' || (event.key === 'Enter' && highlight.value !== null)) &&
    suggestionsVisible.value &&
    field.selectionStart === field.selectionEnd
  ) {
    event.preventDefault()
    event.stopPropagation()
    const suggestion = suggestions.value[highlight.value ?? 0]
    if (suggestion) choose(suggestion)
    return
  }
  if (event.key === 'Enter') {
    // The page still handles Enter (it opens the selected entry).
    commit(false)
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (suggestionsVisible.value) {
      portal.suggestionsOpen.value = false
      highlight.value = null
      return
    }
    void portal.setQuery('')
  }
}

function onCaret(event: Event) {
  const field = event.target as HTMLInputElement
  const position = field.selectionStart ?? field.value.length
  if (event.type !== 'focus' && position === caret.value) return
  caret.value = position
  highlight.value = null
  portal.suggestionsOpen.value = suggestions.value.length > 0
}

function onBlur() {
  commit(false)
  portal.suggestionsOpen.value = false
  highlight.value = null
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
          role="combobox"
          aria-autocomplete="list"
          :aria-expanded="suggestionsVisible"
          :aria-controls="suggestionsVisible ? 'portal-query-suggestions' : undefined"
          :aria-activedescendant="
            suggestionsVisible && highlight !== null ? optionId(highlight) : undefined
          "
          @input="onInput"
          @keydown="onKeydown"
          @focus="onCaret"
          @click="onCaret"
          @keyup="onCaret"
          @select="onCaret"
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
      v-if="suggestionsVisible"
      id="portal-query-suggestions"
      role="listbox"
      aria-label="Query suggestions"
      class="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-md border border-default bg-elevated text-sm shadow"
    >
      <li
        v-for="(suggestion, index) in suggestions"
        :id="optionId(index)"
        :key="suggestion"
        role="option"
        :aria-selected="index === highlight"
        class="cursor-pointer px-2 py-1"
        :class="index === highlight ? 'bg-muted' : ''"
        @mousedown.prevent
        @click="choose(suggestion)"
      >
        {{ suggestion }}
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { z } from 'zod'
import { entryFaviconSchema, requestSpecSchema, type RequestSpec } from '#shared/contracts'
import type { ActionPrompt, HistoryRow, PortalEntry } from '../types/portal'
import { ApiError, apiFetch } from '../utils/api'
import { linkOrderSorts } from '../utils/links'
import { isPathLocked } from '../utils/view'

const props = defineProps<{
  open: boolean
  entry: PortalEntry | null
  creating: boolean
  showHistory?: boolean
}>()
const emit = defineEmits<{ close: []; saved: [entry: PortalEntry] }>()
const portal = usePortal()

const entryFormSchema = z.object({
  name: z.string().trim().min(1).max(200),
  host: z.string().max(500),
  description: z.string().max(4000),
  faviconUrl: entryFaviconSchema,
})
const editorState = computed(() => ({
  name: name.value,
  host: host.value,
  description: description.value,
  faviconUrl: faviconUrl.value,
}))

const linkTypes = ['web', 'api', 'ssh', 'vnc', 'rdp', 'telnet', 'other'] as const
const checkKinds = ['icmp', 'tcp', 'http', 'image'] as const
const roles = ['anonymous', 'viewer', 'editor', 'admin'] as const

interface DraftLink {
  label: string
  urlTemplate: string
  type: (typeof linkTypes)[number]
  isPrimary: boolean
  iconRef: string | null
}
interface DraftField {
  key: string
  label: string
  type: 'text' | 'url' | 'number' | 'secret'
  value: string
  masked: boolean
  dirty: boolean
  present: boolean
}
interface DraftCheck {
  name: string
  kind: (typeof checkKinds)[number]
  executor: 'server' | 'client'
  intervalSeconds: number
  timeoutMs: number
  tlsVerify: boolean
  host: string
  port: string
  linkLabel: string
  method: string
  urlTemplate: string
  requestSpec: RequestSpec | null
}
interface DraftAction {
  icon: string | null
  name: string
  confirm: boolean
  minRole: (typeof roles)[number]
  method: string
  urlTemplate: string
  requestSpec: RequestSpec | null
  inputs: ActionPrompt[]
}

const iconPreview = computed(() => {
  if (!iconRef.value) {
    return props.entry?.iconUrl ?? null
  }
  if (iconRef.value.startsWith('lucide:')) {
    return `/api/icons/lucide/${encodeURIComponent(iconRef.value.slice('lucide:'.length))}`
  }
  if (iconRef.value.startsWith('upload:')) {
    if (props.entry?.iconRef === iconRef.value) return props.entry.iconUrl
    return iconChoices.value.find((choice) => choice.ref === iconRef.value)?.url ?? null
  }
  return null
})
const suppliedInput = ref<HTMLInputElement | null>(null)
const iconRef = ref<string | null>(null)
const faviconUrl = ref('')
const iconQuery = ref('')
const iconChoices = ref<Array<{ ref: string; name: string; url: string }>>([])
const name = ref('')
const description = ref('')
const host = ref('')
const sort = ref(0)
const tags = ref<string[]>([])
const tagDraft = ref('')
const links = ref<DraftLink[]>([])
const fields = ref<DraftField[]>([])
const checks = ref<DraftCheck[]>([])
const actions = ref<DraftAction[]>([])
const history = ref<HistoryRow[]>([])
const formError = ref('')
const actionEpoch = ref(0)
const confirmOpen = ref(false)
const confirmWarnings = ref<string[]>([])
const dragIndex = ref<number | null>(null)

const locked = (path: string) =>
  props.entry ? isPathLocked(props.entry.editMode, props.entry.managedFields, path) : false
const editable = computed(
  () => portal.canWrite.value && (props.creating || props.entry?.editMode !== 'locked'),
)
const canDelete = computed(
  () =>
    !props.creating &&
    props.entry &&
    (props.entry.editMode === null || props.entry.editMode === 'free'),
)
const tagSuggestions = computed(() => portal.tags.value.map((tag) => tag.label))

watch(
  () => [props.open, props.entry?.id, props.creating, props.showHistory] as const,
  () => {
    if (!props.open) {
      return
    }
    formError.value = ''
    confirmOpen.value = false
    if (props.creating || !props.entry) {
      blank()
      history.value = []
      return
    }
    fill(props.entry)
    void loadHistory(props.entry.id)
    if (props.showHistory) {
      void nextTick(() => {
        document.getElementById('entry-history')?.scrollIntoView({ block: 'start' })
      })
    }
  },
)

function blank() {
  iconRef.value = null
  faviconUrl.value = ''
  name.value = ''
  description.value = ''
  host.value = ''
  sort.value = 0
  tags.value = []
  links.value = []
  checks.value = []
  actions.value = []
  fields.value = portal.fields.value.map((field) => ({
    key: field.key,
    label: field.label,
    type: field.type,
    value: '',
    masked: field.type === 'secret',
    dirty: false,
    present: false,
  }))
}

function fill(entry: PortalEntry) {
  iconRef.value = entry.iconRef
  faviconUrl.value = entry.faviconUrl ?? ''
  name.value = entry.name
  description.value = entry.description
  host.value = entry.host ?? ''
  sort.value = entry.sort
  tags.value = entry.tags.map((tag) => tag.label)
  links.value = [...entry.links]
    .sort((left, right) => left.sort - right.sort)
    .map((link) => ({
      label: link.label,
      urlTemplate: link.urlTemplate,
      type: linkTypes.includes(link.type as (typeof linkTypes)[number])
        ? (link.type as (typeof linkTypes)[number])
        : 'web',
      isPrimary: link.isPrimary,
      iconRef: link.iconRef,
    }))
  fields.value = portal.fields.value.map((field) => {
    const current = entry.fields.find((item) => item.key === field.key)
    return {
      key: field.key,
      label: field.label,
      type: field.type,
      value: current?.value ?? '',
      masked: current?.masked ?? field.type === 'secret',
      dirty: false,
      present: Boolean(current),
    }
  })
  checks.value = entry.checks.map((check) => ({
    name: check.name,
    kind: check.kind,
    executor: check.executor,
    intervalSeconds: check.intervalSeconds,
    timeoutMs: check.timeoutMs,
    tlsVerify: check.tlsVerify,
    host: check.host ?? '',
    port: check.port === null ? '' : String(check.port),
    linkLabel: entry.links.find((link) => link.id === check.linkId)?.label ?? '',
    requestSpec: check.requestSpec ? requestSpecSchema.parse(check.requestSpec) : null,
    method: check.requestSpec?.method ?? 'GET',
    urlTemplate: check.requestSpec?.urlTemplate ?? '',
  }))
  actions.value = entry.actions.map((action) => ({
    name: action.name,
    icon: action.icon,
    requestSpec: requestSpecSchema.parse(action.requestSpec),
    confirm: action.confirm,
    minRole: roles.includes(action.minRole as (typeof roles)[number])
      ? (action.minRole as (typeof roles)[number])
      : 'editor',
    method: action.requestSpec.method,
    urlTemplate: action.requestSpec.urlTemplate,
    inputs: action.inputs ?? [],
  }))
}

async function searchIcons() {
  const body = await apiFetch<{ icons: Array<{ ref: string; name: string; url: string }> }>(
    `/api/v1/icons?q=${encodeURIComponent(iconQuery.value)}`,
  )
  iconChoices.value = body.icons
}

async function refetchFavicon() {
  if (!props.entry) {
    return
  }
  await apiFetch(`/api/v1/entries/${props.entry.id}/favicon`, { method: 'POST', body: {} })
  formError.value = 'Favicon refetch started'
}

async function supplyFavicon(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || !props.entry) return
  try {
    const types: Record<string, string> = {
      svg: 'image/svg+xml',
      png: 'image/png',
      webp: 'image/webp',
      ico: 'image/x-icon',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
    }
    const contentType = file.type || types[file.name.split('.').pop()?.toLowerCase() ?? '']
    if (!contentType) throw new Error('Choose an SVG, PNG, WebP, ICO, JPEG or GIF image')
    const bytes = new Uint8Array(await file.arrayBuffer())
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    await apiFetch(`/api/v1/entries/${props.entry.id}/favicon`, {
      method: 'PUT',
      body: { contentType, data: btoa(binary) },
    })
    formError.value = 'Favicon supplied and retained until explicitly removed or replaced'
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'Favicon upload failed'
  } finally {
    input.value = ''
  }
}
async function removeSuppliedFavicon() {
  if (!props.entry) return
  try {
    await apiFetch(`/api/v1/entries/${props.entry.id}/favicon`, { method: 'DELETE' })
    formError.value = 'Supplied image removed; automatic discovery restored'
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'Favicon removal failed'
  }
}

function addTag() {
  const value = tagDraft.value.trim()
  if (!value || tags.value.includes(value)) {
    tagDraft.value = ''
    return
  }
  tags.value = [...tags.value, value]
  tagDraft.value = ''
}

function removeTag(label: string) {
  if (locked(`tags:${label}`)) {
    return
  }
  tags.value = tags.value.filter((tag) => tag !== label)
}

function addLink() {
  links.value = [
    ...links.value,
    {
      label: 'Link',
      urlTemplate: 'https://',
      type: 'web',
      isPrimary: links.value.length === 0,
      iconRef: null,
    },
  ]
}

// Copies a link, also a managed one, as a new editable link below it.
function duplicateLink(index: number) {
  const source = links.value[index]
  if (!source) {
    return
  }
  const labels = new Set(links.value.map((link) => link.label))
  const copyLabel = (suffix: string) =>
    source.label.slice(0, 200 - suffix.length).trimEnd() + suffix
  let label = copyLabel(' copy')
  for (let number = 2; labels.has(label); number += 1) {
    label = copyLabel(` copy ${number}`)
  }
  const copy = [...links.value]
  copy.splice(index + 1, 0, { ...source, label, isPrimary: false })
  links.value = copy
}

function startLinkDrag(event: DragEvent, index: number) {
  dragIndex.value = index
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    // Firefox only starts a drag when the transfer carries data.
    event.dataTransfer.setData('text/plain', links.value[index]?.label ?? '')
  }
}

function makePrimary(index: number) {
  links.value = links.value.map((link, linkIndex) => ({ ...link, isPrimary: linkIndex === index }))
}

function moveLink(index: number, direction: -1 | 1) {
  const next = index + direction
  const current = links.value[index]
  const neighbor = links.value[next]
  if (
    !current ||
    !neighbor ||
    locked(`links:${current.label}`) ||
    locked(`links:${neighbor.label}`)
  ) {
    return
  }
  const copy = [...links.value]
  copy[index] = neighbor
  copy[next] = current
  links.value = copy
}

function onDrop(index: number) {
  const from = dragIndex.value
  dragIndex.value = null
  if (from === null || from === index) {
    return
  }
  const moving = links.value[from]
  if (!moving || locked(`links:${moving.label}`)) {
    return
  }
  const copy = [...links.value]
  const [item] = copy.splice(from, 1)
  if (!item) {
    return
  }
  copy.splice(index, 0, item)
  links.value = copy
}

function changeCheckKind(check: (typeof checks.value)[number]) {
  if (check.kind === 'image') {
    check.urlTemplate = ''
    check.requestSpec = null
    check.method = 'GET'
  }
}

function addCheck() {
  checks.value = [
    ...checks.value,
    {
      requestSpec: null,
      name: 'Ping',
      kind: 'icmp',
      executor: 'server',
      intervalSeconds: 60,
      timeoutMs: 5000,
      tlsVerify: false,
      host: '',
      port: '',
      linkLabel: '',
      method: 'GET',
      urlTemplate: 'https://{{host}}/',
    },
  ]
}

function addAction() {
  actions.value = [
    ...actions.value,
    {
      icon: null,
      requestSpec: requestSpec('POST', 'https://{{host}}/', false, 5000),
      name: 'Request',
      confirm: true,
      minRole: 'editor',
      method: 'POST',
      urlTemplate: 'https://{{host}}/',
      inputs: [],
    },
  ]
}

function requestSpec(method: string, urlTemplate: string, tlsVerify: boolean, timeoutMs: number) {
  return {
    method,
    urlTemplate,
    headers: {},
    bodyTemplate: null,
    tlsVerify,
    timeoutMs,
    expectation: {
      status: ['2xx'],
      bodyContains: null,
      bodyRegex: null,
      jsonPath: null,
      equals: null,
    },
  }
}

watchEffect(() => {
  for (const check of checks.value)
    if (check.kind === 'http' && !check.requestSpec)
      check.requestSpec = requestSpec(
        check.method,
        check.urlTemplate,
        check.tlsVerify,
        check.timeoutMs,
      )
})

function buildBody(confirmDuplicates: boolean) {
  const managedLinkSorts = new Map(
    (props.creating ? [] : (props.entry?.links ?? []))
      .filter((link) => locked(`links:${link.label}`))
      .map((link) => [link.label, link.sort]),
  )
  const linkSorts = linkOrderSorts(links.value.map((link) => managedLinkSorts.get(link.label)))
  return {
    name: name.value,
    description: description.value,
    iconRef: iconRef.value,
    faviconUrl: faviconUrl.value.trim() || null,
    host: host.value,
    sort: Number(sort.value) || 0,
    tags: tags.value,
    links: links.value.map((link, index) => ({ ...link, sort: linkSorts[index]! })),
    fields: fields.value.flatMap((field) => {
      if (field.type === 'secret') {
        return field.dirty ? [{ key: field.key, value: field.value }] : []
      }
      if (!field.value && !field.present) {
        return []
      }
      return [{ key: field.key, value: field.value }]
    }),
    checks: checks.value.map((check) => ({
      name: check.name,
      kind: check.kind,
      executor: check.executor,
      intervalSeconds: check.intervalSeconds,
      timeoutMs:
        check.kind === 'http' ? (check.requestSpec?.timeoutMs ?? check.timeoutMs) : check.timeoutMs,
      tlsVerify:
        check.kind === 'http' ? (check.requestSpec?.tlsVerify ?? check.tlsVerify) : check.tlsVerify,
      host: check.host || null,
      port: check.port ? Number(check.port) : null,
      linkLabel: check.linkLabel || null,
      requestSpec:
        check.kind === 'http' || (check.kind === 'image' && check.urlTemplate.trim())
          ? {
              ...(check.requestSpec ??
                requestSpec(check.method, check.urlTemplate, check.tlsVerify, check.timeoutMs)),
              method: check.kind === 'image' ? 'GET' : check.method,
              urlTemplate: check.urlTemplate,
            }
          : null,
    })),
    actions: actions.value.map((action) => ({
      name: action.name,
      confirm: action.confirm,
      minRole: action.minRole,
      icon: action.icon,
      inputs: action.inputs,
      requestSpec: {
        ...(action.requestSpec ?? requestSpec(action.method, action.urlTemplate, false, 5000)),
        method: action.method,
        urlTemplate: action.urlTemplate,
      },
    })),
    confirmDuplicates,
  }
}

async function save(confirmDuplicates = false) {
  formError.value = ''
  if (links.value.length > 0 && links.value.filter((link) => link.isPrimary).length !== 1) {
    formError.value = 'Choose one primary link'
    return
  }
  try {
    const result = props.creating
      ? await apiFetch<{ entry: PortalEntry }>('/api/v1/entries', {
          method: 'POST',
          body: buildBody(confirmDuplicates),
        })
      : await apiFetch<{ entry: PortalEntry }>(`/api/v1/entries/${props.entry?.id}`, {
          method: 'PATCH',
          body: buildBody(confirmDuplicates),
        })
    confirmOpen.value = false
    actionEpoch.value += 1
    emit('saved', result.entry)
    if (!props.creating && props.entry) {
      void loadHistory(props.entry.id)
    }
  } catch (error) {
    if (error instanceof ApiError && error.code === 'confirm_duplicate') {
      confirmWarnings.value = warningMessages(error.details.warnings)
      confirmOpen.value = true
      return
    }
    formError.value = error instanceof Error ? error.message : 'Could not save'
  }
}

async function removeEntry() {
  if (!props.entry) {
    return
  }
  await apiFetch(`/api/v1/entries/${props.entry.id}`, { method: 'DELETE', body: {} })
  emit('close')
  emit('saved', props.entry)
}

async function reveal(field: DraftField) {
  if (!props.entry) {
    return
  }
  const body = await apiFetch<{ value: string }>(
    `/api/v1/entries/${props.entry.id}/fields/${encodeURIComponent(field.key)}/reveal`,
    { method: 'POST', body: {} },
  )
  field.value = body.value
  field.masked = false
}

async function copyValue(value: string) {
  await navigator.clipboard.writeText(value)
}

async function loadHistory(id: string) {
  const body = await apiFetch<{ history: HistoryRow[] }>(`/api/v1/entries/${id}/history`)
  history.value = body.history
}

async function restore(row: HistoryRow) {
  if (!props.entry) {
    return
  }
  const restored = await apiFetch<PortalEntry>(
    `/api/v1/entries/${props.entry.id}/history/${row.id}/restore`,
    { method: 'POST', body: {} },
  )
  fill(restored)
  emit('saved', restored)
  await loadHistory(props.entry.id)
}

function warningMessages(warnings: unknown): string[] {
  if (!Array.isArray(warnings)) {
    return ['Another entry already uses this name or host.']
  }
  return warnings.map((warning) => {
    if (warning && typeof warning === 'object' && 'message' in warning) {
      return String(warning.message)
    }
    return 'Another entry already uses this name or host.'
  })
}

function diffText(diff: Record<string, unknown>): string {
  const copy = { ...diff }
  delete copy.snapshot
  return JSON.stringify(copy, null, 2)
}
</script>

<template>
  <USlideover
    :open="open"
    :title="creating ? 'New entry' : (entry?.name ?? 'Entry')"
    :description="
      showHistory ? 'Changes to this device.' : 'Edit the bookmark, its links, and its history.'
    "
    :ui="{ content: 'max-w-xl' }"
    @update:open="
      (value: boolean) => {
        if (!value) emit('close')
      }
    "
  >
    <template #body>
      <div class="space-y-4 text-sm">
        <p v-if="entry?.editMode === 'locked'" class="rounded bg-warning/10 px-2 py-1 text-warning">
          This entry is locked by its Ansible scope. Managed attributes cannot be changed here.
        </p>
        <p
          v-else-if="entry?.editMode === 'field_ownership'"
          class="rounded bg-warning/10 px-2 py-1 text-warning"
        >
          Ansible owns the highlighted attributes. Those fields stay read-only; everything else can
          be edited.
        </p>
        <p v-if="entry?.scope" class="text-xs text-muted">
          Managed by scope {{ entry.scope
          }}<span v-if="entry.externalKey"> · {{ entry.externalKey }}</span>
        </p>
        <div>
          <h3 class="mb-1 font-medium">Icon</h3>
          <div class="mb-2 flex items-center gap-2">
            <EntryIcon :name="name || 'Entry'" :src="iconPreview" />
            <button
              type="button"
              class="text-xs underline"
              :disabled="locked('iconRef')"
              @click="iconRef = null"
            >
              Letter or favicon
            </button>
            <button v-if="entry" type="button" class="text-xs underline" @click="refetchFavicon">
              Refetch favicon
            </button>
          </div>
          <div v-if="entry" class="my-2 flex flex-wrap gap-2">
            <UButton
              type="button"
              size="sm"
              color="neutral"
              variant="outline"
              @click="suppliedInput?.click()"
              >Choose favicon file</UButton
            >
            <input
              id="entry-supplied-favicon"
              ref="suppliedInput"
              aria-label="Supplied favicon file"
              type="file"
              class="sr-only"
              accept="image/svg+xml,image/png,image/webp,image/x-icon,image/vnd.microsoft.icon,image/jpeg,image/gif"
              @change="supplyFavicon"
            />
            <UButton
              v-if="entry.faviconStatus?.source === 'supplied'"
              type="button"
              size="sm"
              color="error"
              variant="soft"
              @click="removeSuppliedFavicon"
              >Remove supplied favicon</UButton
            >
          </div>
          <p v-if="entry?.faviconStatus?.error" class="text-sm text-warning" role="status">
            Favicon: {{ entry.faviconStatus.error }}.
            {{
              entry.faviconStatus.retryPaused
                ? 'Automatic retries are paused after repeated permanent failures.'
                : entry.faviconStatus.source === 'supplied'
                  ? 'The supplied image is retained.'
                  : 'Automatic retry is scheduled.'
            }}
            You can refetch now.
          </p>
          <p v-if="entry?.faviconStatus" class="text-xs text-muted">
            Source: {{ entry.faviconStatus.source || 'fetched' }}
            <template v-if="entry.faviconStatus.suppliedAt">
              · supplied {{ entry.faviconStatus.suppliedAt }} by
              {{ entry.faviconStatus.suppliedBy }}</template
            >
          </p>
          <div class="flex gap-1">
            <UInput
              v-model="iconQuery"
              class="flex-1"
              placeholder="Search icons"
              :readonly="locked('iconRef')"
              :variant="locked('iconRef') ? 'soft' : 'outline'"
            />
            <UButton type="button" size="sm" color="neutral" variant="outline" @click="searchIcons"
              >Search</UButton
            >
          </div>
          <div class="mt-2 flex flex-wrap gap-1">
            <button
              v-for="choice in iconChoices"
              :key="choice.ref"
              type="button"
              class="rounded border border-default p-1"
              :title="choice.name"
              @click="iconRef = choice.ref"
            >
              <img :src="choice.url" alt="" class="size-5" />
            </button>
          </div>
        </div>

        <UForm
          id="entry-editor"
          :schema="entryFormSchema"
          :state="editorState"
          @submit="save(false)"
        >
          <UFormField name="name" label="Name">
            <UInput
              v-model="name"
              :readonly="locked('name')"
              :variant="locked('name') ? 'soft' : 'outline'"
              class="w-full"
              data-testid="entry-name"
            />
          </UFormField>
          <UFormField name="host" label="Host">
            <UInput
              v-model="host"
              :readonly="locked('host')"
              :variant="locked('host') ? 'soft' : 'outline'"
              class="w-full"
              data-testid="entry-host"
            />
          </UFormField>
          <UFormField name="description" label="Description">
            <UTextarea
              v-model="description"
              :readonly="locked('description')"
              :variant="locked('description') ? 'soft' : 'outline'"
              :rows="3"
              class="w-full"
            />
          </UFormField>
          <details class="mt-3" :open="Boolean(faviconUrl)">
            <summary class="cursor-pointer text-muted">Expert options</summary>
            <UFormField
              name="faviconUrl"
              label="Favicon URL, path or data URI"
              description="Leave empty for automatic discovery. A path is relative to the primary HTTP(S) link. A chosen library or uploaded icon takes priority. Save to fetch the image."
              class="mt-2"
            >
              <UInput
                v-model="faviconUrl"
                :readonly="locked('faviconUrl')"
                :variant="locked('faviconUrl') ? 'soft' : 'outline'"
                placeholder="/assets/device-icon.png or https://device.example/icon.svg"
                class="w-full"
                data-testid="entry-favicon-url"
              />
            </UFormField>
          </details>
        </UForm>
        <UFormField label="Manual sort">
          <UInput
            v-model.number="sort"
            type="number"
            :readonly="locked('sort')"
            :variant="locked('sort') ? 'soft' : 'outline'"
            class="w-full"
          />
        </UFormField>

        <div>
          <h3 class="mb-1 font-medium">Tags</h3>
          <div class="mb-1 flex flex-wrap gap-1">
            <span
              v-for="tag in tags"
              :key="tag"
              class="inline-flex items-center gap-1 rounded bg-accented px-2 py-0.5"
            >
              {{ tag }}
              <button
                v-if="!locked(`tags:${tag}`)"
                type="button"
                :aria-label="`Remove ${tag}`"
                @click="removeTag(tag)"
              >
                ×
              </button>
            </span>
          </div>
          <div class="flex gap-1">
            <input
              v-model="tagDraft"
              list="tag-suggestions"
              class="w-full rounded border border-default px-2 py-1 bg-default"
              placeholder="namespace:value"
              @keydown.enter.prevent="addTag"
            />
            <datalist id="tag-suggestions">
              <option v-for="suggestion in tagSuggestions" :key="suggestion" :value="suggestion" />
            </datalist>
            <UButton type="button" size="sm" color="neutral" variant="outline" @click="addTag"
              >Add</UButton
            >
          </div>
        </div>

        <div>
          <div class="mb-1 flex items-center justify-between">
            <h3 class="font-medium">Links</h3>
            <UButton
              type="button"
              size="xs"
              color="neutral"
              variant="outline"
              :disabled="!editable"
              @click="addLink"
              >Add link</UButton
            >
          </div>
          <div
            v-for="(link, index) in links"
            :key="index"
            class="mb-2 space-y-1 rounded border border-default p-2"
            @dragover.prevent
            @drop.prevent="onDrop(index)"
          >
            <div class="flex gap-1">
              <button
                type="button"
                class="cursor-grab px-1 text-muted"
                aria-label="Drag to reorder the link"
                title="Drag to reorder"
                draggable="true"
                @dragstart="startLinkDrag($event, index)"
              >
                ⋮⋮
              </button>
              <UInput
                v-model="link.label"
                :readonly="locked(`links:${link.label}`)"
                :variant="locked(`links:${link.label}`) ? 'soft' : 'outline'"
                class="flex-1"
                placeholder="Label"
              />
              <select
                v-model="link.type"
                class="rounded border border-default px-1 bg-default"
                :disabled="locked(`links:${link.label}`)"
              >
                <option v-for="type in linkTypes" :key="type" :value="type">{{ type }}</option>
              </select>
            </div>
            <UInput
              v-model="link.urlTemplate"
              :readonly="locked(`links:${link.label}`)"
              :variant="locked(`links:${link.label}`) ? 'soft' : 'outline'"
              class="w-full"
              placeholder="URL template"
            />
            <div class="flex gap-2">
              <label class="flex items-center gap-1">
                <input
                  :checked="link.isPrimary"
                  type="radio"
                  name="primary-link"
                  :disabled="locked(`links:${link.label}`)"
                  @change="makePrimary(index)"
                />
                Primary
              </label>
              <button type="button" class="text-xs" @click="moveLink(index, -1)">Up</button>
              <button type="button" class="text-xs" @click="moveLink(index, 1)">Down</button>
              <button
                type="button"
                class="text-xs"
                :disabled="!editable"
                @click="duplicateLink(index)"
              >
                Duplicate
              </button>
              <button
                v-if="!locked(`links:${link.label}`)"
                type="button"
                class="text-xs text-error"
                @click="links.splice(index, 1)"
              >
                Remove
              </button>
            </div>
          </div>
        </div>

        <div>
          <h3 class="mb-1 font-medium">Fields</h3>
          <div v-for="field in fields" :key="field.key" class="mb-2">
            <label class="mb-0.5 block text-xs text-muted">{{ field.label }}</label>
            <div class="flex gap-1">
              <UInput
                v-model="field.value"
                :type="field.masked ? 'password' : 'text'"
                :readonly="locked(`fields:${field.key}`)"
                :variant="locked(`fields:${field.key}`) ? 'soft' : 'outline'"
                class="w-full"
                @input="field.dirty = true"
              />
              <UButton
                v-if="field.type === 'secret' && entry"
                type="button"
                size="xs"
                color="neutral"
                variant="outline"
                @click="reveal(field)"
                >Reveal</UButton
              >
              <UButton
                v-if="field.value"
                type="button"
                size="xs"
                color="neutral"
                variant="ghost"
                @click="copyValue(field.value)"
                >Copy</UButton
              >
            </div>
          </div>
        </div>

        <div>
          <div class="mb-1 flex items-center justify-between">
            <h3 class="font-medium">Checks</h3>
            <UButton
              type="button"
              size="xs"
              color="neutral"
              variant="outline"
              :disabled="!editable"
              @click="addCheck"
              >Add check</UButton
            >
          </div>
          <p class="mb-1 text-xs text-muted">
            Server checks run on a schedule. HTTP/TCP browser checks only see whether a request
            starts; they cannot read status codes or probe HTTP targets from an HTTPS page.
            Untrusted certificates make results unreliable. ICMP needs CAP_NET_RAW on the server;
            otherwise those checks stay unknown.
          </p>
          <p class="text-xs text-muted">
            Image checks load a configured image (default: the device favicon) without reading its
            bytes. Non-image responses, errors and timeouts count as down. Browser mixed-content
            rules, certificate trust and local-network permissions may also prevent a load. Cached
            or supplied images do not prove device availability.
          </p>
          <div
            v-for="(check, index) in checks"
            :key="index"
            class="mb-2 space-y-1 rounded border border-default p-2"
          >
            <div class="flex gap-1">
              <UInput
                v-model="check.name"
                :readonly="locked(`checks:${check.name}`)"
                :variant="locked(`checks:${check.name}`) ? 'soft' : 'outline'"
                class="flex-1"
              />
              <select
                v-model="check.kind"
                class="rounded border border-default px-1 bg-default"
                @change="changeCheckKind(check)"
              >
                <option v-for="kind in checkKinds" :key="kind" :value="kind">{{ kind }}</option>
              </select>
            </div>
            <div class="flex gap-1">
              <UInput v-model="check.host" class="flex-1" placeholder="Host" />
              <UInput v-model="check.port" class="w-24" placeholder="Port" />
            </div>
            <div v-if="check.kind === 'http' || check.kind === 'image'" class="flex gap-1">
              <UInput v-if="check.kind === 'http'" v-model="check.method" class="w-24" />
              <UInput v-model="check.urlTemplate" class="flex-1" placeholder="URL template" />
            </div>
            <div class="flex flex-wrap gap-2">
              <label
                >Executor<select
                  v-model="check.executor"
                  :disabled="locked(`checks:${check.name}`)"
                >
                  <option value="server">Server</option>
                  <option value="client">Browser</option>
                </select></label
              >
              <label
                >Interval (s)<input
                  v-model.number="check.intervalSeconds"
                  type="number"
                  min="1"
                  :disabled="locked(`checks:${check.name}`)"
                  class="w-20 rounded border"
              /></label>
              <label
                >Timeout (ms)<input
                  v-model.number="check.timeoutMs"
                  type="number"
                  min="1"
                  :disabled="locked(`checks:${check.name}`)"
                  class="w-24 rounded border"
              /></label>
              <label
                ><input
                  v-model="check.tlsVerify"
                  type="checkbox"
                  :disabled="locked(`checks:${check.name}`)"
                />
                Verify TLS (server only)</label
              >
            </div>
            <HttpRequestEditor
              v-if="check.kind === 'http' && check.requestSpec"
              v-model="check.requestSpec"
              :disabled="locked(`checks:${check.name}`)"
            />
            <button
              v-if="!locked(`checks:${check.name}`)"
              type="button"
              class="text-xs text-error"
              @click="checks.splice(index, 1)"
            >
              Remove
            </button>
          </div>
        </div>

        <div>
          <div class="mb-1 flex items-center justify-between">
            <h3 class="font-medium">Actions</h3>
            <UButton
              type="button"
              size="xs"
              color="neutral"
              variant="outline"
              :disabled="!editable"
              @click="addAction"
              >Add action</UButton
            >
          </div>
          <p class="mb-1 text-xs text-muted">
            Actions run on the server. Creating or running one is limited to the action's role,
            which defaults to editor. The server calls the saved URL, including addresses on your
            network.
          </p>
          <ActionRunner v-if="entry" :entry-id="entry.id" :refresh="actionEpoch" />
          <div
            v-for="(action, index) in actions"
            :key="index"
            class="mb-2 space-y-1 rounded border border-default p-2"
          >
            <UInput
              v-model="action.name"
              :readonly="locked(`actions:${action.name}`)"
              :variant="locked(`actions:${action.name}`) ? 'soft' : 'outline'"
              class="w-full"
            />
            <div class="flex gap-1">
              <UInput v-model="action.method" class="w-24" />
              <UInput v-model="action.urlTemplate" class="flex-1" />
            </div>
            <HttpRequestEditor
              v-if="action.requestSpec"
              v-model="action.requestSpec"
              :disabled="locked(`actions:${action.name}`)"
            />
            <label class="block"
              >Minimum role<select
                v-model="action.minRole"
                :disabled="locked(`actions:${action.name}`)"
              >
                <option v-for="role in roles" :key="role" :value="role">{{ role }}</option>
              </select></label
            >
            <label class="flex items-center gap-1">
              <input v-model="action.confirm" type="checkbox" />
              Ask before running
            </label>
            <button
              v-if="!locked(`actions:${action.name}`)"
              type="button"
              class="text-xs text-error"
              @click="actions.splice(index, 1)"
            >
              Remove
            </button>
          </div>
        </div>

        <div v-if="entry" id="entry-history">
          <h3 class="mb-1 font-medium">History</h3>
          <ul class="space-y-2">
            <li v-for="row in history" :key="row.id" class="rounded border border-default p-2">
              <div class="flex items-center justify-between gap-2">
                <span>{{ row.action }} · {{ row.actorLabel }}</span>
                <time class="text-xs text-muted">{{
                  new Date(row.createdAt).toLocaleString()
                }}</time>
              </div>
              <pre class="mt-1 overflow-auto text-xs">{{ diffText(row.diff) }}</pre>
              <UButton
                v-if="row.restorable && editable"
                type="button"
                size="xs"
                class="mt-1"
                color="neutral"
                variant="outline"
                @click="restore(row)"
              >
                Restore this version
              </UButton>
            </li>
          </ul>
        </div>
        <p v-if="formError" class="text-error">{{ formError }}</p>
      </div>
    </template>
    <template #footer>
      <div class="flex gap-2">
        <UButton
          v-if="editable && portal.canWrite.value"
          type="submit"
          form="entry-editor"
          data-testid="save-entry"
          >Save</UButton
        >
        <UButton
          v-if="canDelete && portal.canWrite.value"
          type="button"
          color="error"
          variant="soft"
          @click="removeEntry"
          >Delete</UButton
        >
      </div>
    </template>
  </USlideover>

  <UModal v-model:open="confirmOpen" title="Confirm duplicate">
    <template #body>
      <ul class="mb-3 list-disc pl-5 text-sm">
        <li v-for="warning in confirmWarnings" :key="warning">{{ warning }}</li>
      </ul>
      <div class="flex gap-2">
        <UButton type="button" data-testid="confirm-duplicate" @click="save(true)"
          >Save anyway</UButton
        >
        <UButton type="button" color="neutral" variant="outline" @click="confirmOpen = false"
          >Cancel</UButton
        >
      </div>
    </template>
  </UModal>
</template>

export interface SidebarRow {
  token: string
  title: string
  count: number
}

export interface SidebarStateRow extends SidebarRow {
  mark: string
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * Tag rows of one sidebar section in a fixed alphabetical order. A tag stays listed
 * while it is selected, has matching entries, or belongs to an entry of the current
 * tab (`available`), so rows don't appear, vanish or move while the user filters.
 * Without `available` (no server facets), only tags with matching entries are listed.
 */
export function sidebarTagRows(
  tags: readonly { token: string; title: string }[],
  counts: ReadonlyMap<string, number>,
  selected: (token: string) => boolean,
  available: ReadonlySet<string> | null,
): SidebarRow[] {
  return tags
    .map((tag) => ({ ...tag, count: counts.get(tag.token) ?? 0 }))
    .filter((tag) => tag.count > 0 || selected(tag.token) || available?.has(tag.token) === true)
    .sort((left, right) => collator.compare(left.title, right.title))
}

/**
 * State rows. While the tab has entries with checks, Online and Offline are always
 * listed (with 0 when nothing matches); Unknown only when it counts or is selected.
 * With `checks` unknown (null), only states with matching entries are listed.
 */
export function sidebarStateRows(
  state: { online: number; offline: number; unknown: number },
  selected: (token: string) => boolean,
  checks: boolean | null,
): SidebarStateRow[] {
  const rows: (SidebarStateRow & { fixed: boolean })[] = [
    { token: 'state:online', title: 'Online', count: state.online, mark: 'status-up', fixed: true },
    {
      token: 'state:offline',
      title: 'Offline',
      count: state.offline,
      mark: 'status-down',
      fixed: true,
    },
    {
      token: 'state:unknown',
      title: 'Unknown',
      count: state.unknown,
      mark: 'status-unknown',
      fixed: false,
    },
  ]
  return rows
    .filter((row) => row.count > 0 || selected(row.token) || (checks === true && row.fixed))
    .map(({ fixed: _fixed, ...row }) => row)
}

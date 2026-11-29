export interface EntryFacets {
  mode: 'disjunctive' | 'filtered'
  tags: Record<string, number>
  state: { online: number; offline: number; unknown: number }
  /**
   * Tags and checks of the entries in the current tab, before the sidebar query.
   * The sidebar keeps these rows in place while filtering, so they don't jump.
   */
  available: { tags: string[]; checks: boolean }
}

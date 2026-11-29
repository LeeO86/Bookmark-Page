import { describe, expect, it } from 'vitest'
import { sidebarStateRows, sidebarTagRows } from '../../app/utils/sidebar'

const none = () => false

describe('sidebar rows', () => {
  const tags = [
    { token: 'group:Rack 10', title: 'Rack 10' },
    { token: 'group:Rack 2', title: 'Rack 2' },
    { token: 'group:audio', title: 'audio' },
    { token: 'group:Stale', title: 'Stale' },
  ]

  it('keeps a fixed alphabetical order with the selected value in place', () => {
    const counts = new Map([
      ['group:Rack 10', 4],
      ['group:Rack 2', 1],
      ['group:audio', 9],
    ])
    const selected = (token: string) => token === 'group:Rack 2'
    expect(sidebarTagRows(tags, counts, selected, null).map((row) => row.title)).toEqual([
      'audio',
      'Rack 2',
      'Rack 10',
    ])
  })

  it('keeps rows of the tab visible with 0 while a filter excludes them', () => {
    const counts = new Map([['group:audio', 3]])
    const available = new Set(['group:audio', 'group:Rack 2', 'group:Rack 10'])
    expect(sidebarTagRows(tags, counts, none, available)).toEqual([
      { token: 'group:audio', title: 'audio', count: 3 },
      { token: 'group:Rack 2', title: 'Rack 2', count: 0 },
      { token: 'group:Rack 10', title: 'Rack 10', count: 0 },
    ])
  })

  it('always lists Online and Offline while the tab has checks', () => {
    const empty = { online: 0, offline: 0, unknown: 0 }
    expect(sidebarStateRows(empty, none, true).map((row) => row.title)).toEqual([
      'Online',
      'Offline',
    ])
    expect(sidebarStateRows({ ...empty, unknown: 2 }, none, true).map((row) => row.title)).toEqual([
      'Online',
      'Offline',
      'Unknown',
    ])
    expect(sidebarStateRows(empty, none, false)).toEqual([])
    expect(sidebarStateRows({ ...empty, offline: 1 }, none, null).map((row) => row.title)).toEqual([
      'Offline',
    ])
    const selected = (token: string) => token === 'state:unknown'
    expect(sidebarStateRows(empty, selected, false).map((row) => row.title)).toEqual(['Unknown'])
  })
})

import { describe, expect, it } from 'vitest'
import {
  appendQueryTerm,
  applySuggestion,
  combineQueries,
  joinQueryPills,
  queryChips,
  queryPillLabel,
  removeQueryChip,
  queryHasTerm,
  toggleQueryTerm,
  splitQueryPills,
  suggestQuery,
} from '../../shared/query-chips'
import { parseQuery } from '../../shared/query'

describe('query chips', () => {
  it('splits terms, joins, and negation', () => {
    expect(queryChips('type:audio room:studio1').chips.map((chip) => chip.text)).toEqual([
      'type:audio',
      'room:studio1',
    ])
    const orQuery = queryChips('type:audio OR room:studio1')
    expect(orQuery.chips.map((chip) => [chip.text, chip.join])).toEqual([
      ['type:audio', 'and'],
      ['room:studio1', 'or'],
    ])
    expect(queryChips('-type:audio').chips[0]).toMatchObject({
      text: '-type:audio',
      negated: true,
      kind: 'tag',
    })
    expect(queryChips('NOT type:audio').chips[0]?.text).toBe('NOT type:audio')
    expect(queryChips('(room:a OR room:b) type:audio').chips.map((chip) => chip.kind)).toEqual([
      'group',
      'tag',
    ])
    expect(queryChips('(a').error?.message).toBeTruthy()
  })

  it('removes a chip and appends AND, OR, and NOT', () => {
    expect(removeQueryChip('type:audio OR room:studio1', 0)).toBe('room:studio1')
    expect(removeQueryChip('type:audio room:studio1', 1)).toBe('type:audio')
    expect(appendQueryTerm('', 'type:audio', 'and')).toBe('type:audio')
    expect(appendQueryTerm('type:audio', 'room:1', 'or')).toBe('type:audio OR room:1')
    expect(appendQueryTerm('type:audio', 'spare', 'not')).toBe('type:audio -spare')
    expect(appendQueryTerm('type:audio', 'studio 1', 'and')).toBe('type:audio "studio 1"')
    expect(combineQueries('a OR b', 'type:audio')).toBe('(a OR b) (type:audio)')
  })

  it('suggests tags and operators from the active token', () => {
    const tags = [
      { label: 'type:audio', namespace: 'type', value: 'audio', displayLabel: null },
      { label: 'type:video', namespace: 'type', value: 'video', displayLabel: null },
    ]
    expect(suggestQuery('type:au', tags, ['note'])).toEqual(['type:audio'])
    expect(suggestQuery('has:n', [], ['note'])).toEqual(['has:note'])
    expect(applySuggestion('type:au room:1', 'type:audio', 'type:au'.length)).toBe(
      'type:audio room:1',
    )
  })

  it('toggles facets and removes every duplicate without disturbing other filters', () => {
    const token = 'group:Infrastruktur'
    expect(toggleQueryTerm('', token, 'and')).toBe(token)
    expect(toggleQueryTerm(token, token, 'and')).toBe('')
    expect(toggleQueryTerm(`${token} ${token} ${token}`, token, 'and')).toBe('')
    expect(toggleQueryTerm(`${token} room:studio ${token}`, token, 'and')).toBe('room:studio')
    expect(toggleQueryTerm('(group:Infrastruktur OR room:a) type:audio', token, 'and')).toBe(
      'room:a type:audio',
    )
  })

  it('compares parsed quoted values and toggles OR and NOT facets', () => {
    expect(queryHasTerm('group:"Control Room"', 'group:Control Room')).toBe(true)
    expect(toggleQueryTerm('group:"Control Room"', 'group:Control Room', 'and')).toBe('')
    expect(toggleQueryTerm('room:a OR room:b', 'room:b', 'or')).toBe('room:a')
    expect(toggleQueryTerm('NOT room:a -room:a', 'room:a', 'not')).toBe('')
    expect(toggleQueryTerm('room:a', 'room:a', 'not')).toBe('-room:a')
    expect(toggleQueryTerm('-room:a', 'room:a', 'and')).toBe('room:a')
    expect(queryHasTerm('-room:a', 'room:a')).toBe(true)
    expect(queryHasTerm('room:A', 'room:a')).toBe(false)
    expect(toggleQueryTerm('(room:a', 'room:b', 'and')).toBe('(room:a')
    expect(toggleQueryTerm('room:a OR room:b', 'type:audio', 'and')).toBe(
      '(room:a OR room:b) type:audio',
    )
  })

  it('splits simple queries into filter pills and free text', () => {
    expect(splitQueryPills('state:online cisco group:"Control Room"')).toEqual({
      pills: ['state:online', 'group:"Control Room"'],
      text: 'cisco',
      simple: true,
    })
    expect(
      splitQueryPills('-group:Lab NOT #spare "core switch" -mixer AND has:note is:up'),
    ).toEqual({
      pills: ['-group:Lab', 'NOT #spare', 'has:note', 'is:up'],
      text: '"core switch" -mixer',
      simple: true,
    })
    expect(splitQueryPills('')).toEqual({ pills: [], text: '', simple: true })
    for (const query of ['state:online OR cisco', '(group:a OR group:b) cisco', 'group:"Control']) {
      expect(splitQueryPills(query)).toEqual({ pills: [], text: query, simple: false })
    }
  })

  it('joins pills and the typed text without changing the query', () => {
    expect(joinQueryPills([], 'cisco ')).toBe('cisco ')
    expect(joinQueryPills(['state:online'], '')).toBe('state:online')
    expect(joinQueryPills(['state:online'], '   ')).toBe('state:online')
    expect(joinQueryPills(['state:online', '-#spare'], ' cisco ')).toBe(
      'state:online -#spare cisco ',
    )
    const query = 'cisco group:"Control Room" -"core switch" state:offline'
    const split = splitQueryPills(query)
    const joined = joinQueryPills(split.pills, split.text)
    expect(joined).toBe('group:"Control Room" state:offline cisco -"core switch"')
    expect(splitQueryPills(joined)).toEqual(split)
    expect(parseQuery(joined).ok).toBe(true)
  })

  it('preserves expressions the pill scanner cannot represent and uses the parsed term kind', () => {
    for (const query of ['NOT NOT group:Studio', 'NOT NOT state:online mixer', '--state:online']) {
      expect(parseQuery(query).ok).toBe(true)
      expect(splitQueryPills(query)).toEqual({ pills: [], text: query, simple: false })
    }
    expect(splitQueryPills(':serial state:online')).toEqual({
      pills: ['state:online'],
      text: ':serial',
      simple: true,
    })
  })

  it('suggests state aliases and contextually valid operators at the caret', () => {
    expect(suggestQuery('online', [], [])).toEqual(['state:online'])
    expect(suggestQuery('OFF', [], [])).toEqual(['state:offline'])
    expect(suggestQuery('state:o', [], [])).toEqual(['state:online', 'state:offline'])
    expect(suggestQuery('a', [], [])).not.toContain('AND')
    expect(suggestQuery('mixer a', [], [])).toEqual(['AND'])
    expect(suggestQuery('mixer OR', [], [])).toEqual(['OR'])
    expect(suggestQuery('no', [], [], 2, ['state:online'])).toEqual(['NOT'])
    expect(suggestQuery('a', [], [], 1, ['state:online'])).toEqual(['AND'])
    expect(suggestQuery('(mixer or device)', [], [], '(mixer or'.length)).toEqual(['OR'])
    expect(suggestQuery('mixer OR -onl', [], [])).toEqual(['state:online'])
    expect(suggestQuery('group:"Studio onl', [], [])).toEqual([])
    expect(applySuggestion('mixer OR --onl', 'state:online')).toBe('mixer OR --state:online')
  })

  it('matches namespaced tag values and display labels without changing the inserted tag', () => {
    const tags = [
      { label: 'group:Audio', namespace: 'group', value: 'Audio', displayLabel: null },
      {
        label: 'room:Sound Hub',
        namespace: 'room',
        value: 'Sound Hub',
        displayLabel: 'Fader Desk',
      },
    ]
    expect(suggestQuery('aUD', tags, [])).toEqual(['group:Audio'])
    expect(suggestQuery('Audio', tags, [])).toEqual(['group:Audio'])
    expect(suggestQuery('FAde', tags, [])).toEqual(['room:Sound Hub'])
    expect(suggestQuery('room:Sou', tags, [])).toEqual(['room:Sound Hub'])
    expect(suggestQuery('group:Audio', tags, [])).toEqual([])
    expect(applySuggestion('mixer -fADE', 'room:Sound Hub')).toBe('mixer -room:"Sound Hub"')
  })

  it('names pills like the sidebar rows', () => {
    const tags = [
      { namespace: 'group', value: 'Control Room', displayLabel: null },
      { namespace: 'room', value: 'ctl-a', displayLabel: 'Control A' },
      { namespace: null, value: 'labor', displayLabel: 'Labor' },
    ]
    expect(queryPillLabel('state:online', tags)).toBe('Online')
    expect(queryPillLabel('-state:offline', tags)).toBe('not Offline')
    expect(queryPillLabel('NOT state:unknown', tags)).toBe('not Unknown')
    expect(queryPillLabel('group:"Control Room"', tags)).toBe('Control Room')
    expect(queryPillLabel('room:ctl-a', tags)).toBe('Control A')
    expect(queryPillLabel('#labor', tags)).toBe('#Labor')
    expect(queryPillLabel('-#labor', tags)).toBe('not #Labor')
    for (const term of ['group:Nope', 'group:Con*', 'is:up', 'has:note', 'room:CTL-A']) {
      expect(queryPillLabel(term, tags)).toBe(term)
    }
  })
})

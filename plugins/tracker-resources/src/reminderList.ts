import { dealReminders, type NextReminderData } from '@hcengineering/contact-resources'
import { type DocumentQuery, mergeQueries, type Ref } from '@hcengineering/core'
import tracker, { type Issue } from '@hcengineering/tracker'
import { getContext, setContext } from 'svelte'
import { readable, type Readable } from 'svelte/store'

type Index = Map<Ref<Issue>, NextReminderData>
const key = Symbol('tracker-reminders')

export function getReminderList (): Readable<Index> {
  return getContext<Readable<Index>>(key) ?? readable(new Map())
}

export function createReminderList (): Readable<Index> {
  const store = dealReminders(tracker.class.Issue)
  setContext(key, store)
  return store
}

export function filterReminders (query: DocumentQuery<Issue>, mode: string, index: Index): DocumentQuery<Issue> {
  if (mode === 'all') return query
  const ids = [...index].filter(([, item]) => mode === 'none' || item.overdue).map(([id]) => id)
  if (mode === 'none' && ids.length === 0) return query
  return mergeQueries<Issue>(query, { _id: mode === 'none' ? { $nin: ids } : { $in: ids } })
}

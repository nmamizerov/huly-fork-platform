import { getCurrentEmployee } from '@hcengineering/contact'
import type { AttachedDoc, Class, Doc, Ref } from '@hcengineering/core'
import { createQuery } from '@hcengineering/presentation'
import { readable, type Readable } from 'svelte/store'

export interface NextReminderData {
  title: string
  date: number
  overdue: boolean
}

interface Reminder<T extends Doc> extends AttachedDoc<T> {
  title: string
  dueDate?: number | null
  doneOn: number | null
  user: ReturnType<typeof getCurrentEmployee>
}

// Share the same nearest deadline and overdue transition between Tracker and related deals.
export function dealReminders<T extends Doc> (target: Ref<Class<T>>, query = createQuery()): Readable<Map<Ref<T>, NextReminderData>> {
  type Index = Map<Ref<T>, NextReminderData>
  return readable<Index>(new Map(), set => {
    set(new Map())
    let timer: ReturnType<typeof setTimeout>
    function refresh (rows: Array<Reminder<T>>): void {
      clearTimeout(timer)
      const index: Index = new Map()
      const now = Date.now()
      let next = Infinity
      for (const row of rows) {
        const date = row.dueDate
        if (date == null || (index.get(row.attachedTo)?.date ?? Infinity) <= date) continue
        index.set(row.attachedTo, { title: row.title, date, overdue: date <= now })
        if (date > now) next = Math.min(next, date)
      }
      set(index)
      if (Number.isFinite(next)) timer = setTimeout(() => refresh(rows), Math.min(next - now, 2147483647))
    }
    query.query('time:class:ToDo' as Ref<Class<Reminder<T>>>, {
      user: getCurrentEmployee(), collection: 'crmReminders', attachedToClass: target, doneOn: null
    }, refresh)
    return () => {
      clearTimeout(timer)
      query.unsubscribe()
    }
  })
}

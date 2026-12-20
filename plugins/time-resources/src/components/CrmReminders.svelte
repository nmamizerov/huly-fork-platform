<script lang="ts">
  import calendar, { AccessLevel, type Calendar, generateEventId } from '@hcengineering/calendar'
  import { getCurrentEmployee } from '@hcengineering/contact'
  import { type Doc, getCurrentAccount, type Ref, SortingOrder } from '@hcengineering/core'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import { makeRank } from '@hcengineering/task'
  import { type ToDo, ToDoPriority, type WorkSlot } from '@hcengineering/time'
  import { languageStore } from '@hcengineering/ui'
  import { onMount } from 'svelte'
  import time from '../plugin'

  export let object: Doc
  export let readonly = false

  const user = getCurrentEmployee()
  const client = getClient()
  const query = createQuery()
  const collection = 'crmReminders'
  let rows: ToDo[] = []
  let now = Date.now()
  let editing: ToDo | null | undefined
  let title = ''
  let date = ''
  let busy = false
  let error = ''
  let expanded = false
  $: ru = $languageStore === 'ru'
  $: query.query(time.class.ToDo, { attachedTo: object._id, attachedToClass: object._class, collection, user },
    result => { rows = result }, { sort: { dueDate: SortingOrder.Ascending } })
  $: pending = rows.filter(row => row.doneOn == null)
  $: done = rows.filter(row => row.doneOn != null)
  $: formatter = new Intl.DateTimeFormat(ru ? 'ru' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })

  onMount(() => {
    const timer = setInterval(() => { now = Date.now() }, 10000)
    return () => clearInterval(timer)
  })

  function localDate (timestamp: number): string {
    const d = new Date(timestamp)
    return new Date(timestamp - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  }

  function edit (row: ToDo | null): void {
    editing = row
    error = ''
    title = row?.title ?? ''
    date = localDate(row?.dueDate && row.dueDate > Date.now() ? row.dueDate : Date.now() + 3600000)
  }

  async function save (row: ToDo | null, complete = false): Promise<void> {
    if (busy || readonly) return
    const dueDate = new Date(date).getTime()
    if (!complete && (!title.trim() || !Number.isFinite(dueDate) || dueDate <= Date.now())) {
      error = ru ? 'Укажите действие и будущее время' : 'Enter an action and a future time'
      return
    }
    busy = true
    error = ''
    try {
      const ops = client.apply(undefined, 'save-crm-reminder')
      let id: Ref<ToDo>
      if (row != null) {
        id = row._id
        await ops.updateCollection(time.class.ToDo, row.space, row._id, row.attachedTo, row.attachedToClass,
          collection, complete ? { doneOn: Date.now() } : { title: title.trim(), dueDate })
      } else {
        const first = await client.findOne(time.class.ToDo, { user, doneOn: null }, { sort: { rank: SortingOrder.Ascending } })
        id = await ops.addCollection(time.class.ToDo, time.space.ToDos, object._id, object._class, collection, {
          user, title: title.trim(), dueDate, doneOn: null, attachedSpace: object.space, priority: ToDoPriority.NoPriority,
          description: '', visibility: 'private', workslots: 0, rank: makeRank(undefined, first?.rank)
        })
      }
      if (!complete) {
        // Only manage this reminder's own internal slot. Inbox delivery is handled by the CRM worker.
        const account = getCurrentAccount()
        const slotId = ('crm-slot-' + id) as Ref<WorkSlot>
        const slot = row ? await client.findOne(time.class.WorkSlot, { _id: slotId, attachedTo: id }) : undefined
        const schedule = { date: dueDate, dueDate: dueDate + 30 * 60000, title: title.trim() }
        if (slot) {
          await ops.updateCollection(time.class.WorkSlot, slot.space, slotId, id, time.class.ToDo, 'workslots', schedule)
        } else {
          await ops.addCollection(time.class.WorkSlot, calendar.space.Calendar, id, time.class.ToDo, 'workslots', {
            ...schedule, eventId: generateEventId(), calendar: (account.uuid + '_calendar') as Ref<Calendar>,
            user: account.primarySocialId, participants: [user], description: '', blockTime: true,
            allDay: false, access: AccessLevel.Owner, visibility: 'freeBusy', reminders: []
          }, slotId)
        }
      }
      const result = await ops.commit()
      if (!result.result) throw new Error('Reminder transaction failed')
      editing = undefined
      now = Date.now()
    } catch (err) {
      console.error(err)
      error = ru ? 'Не удалось сохранить напоминание' : 'Could not save reminder'
    } finally {
      busy = false
    }
  }
</script>

<section class="reminders">
  <header>
    <strong>{ru ? 'Мои напоминания' : 'My reminders'} · {pending.length}</strong>
    {#if !readonly && editing === undefined}
      <button on:click={() => edit(null)} disabled={busy}>{ru ? '+ Напомнить' : '+ Remind me'}</button>
    {/if}
  </header>
  {#if editing !== undefined && !readonly}
    <div class="editor">
      <input aria-label={ru ? 'Действие' : 'Action'} placeholder={ru ? 'Что сделать?' : 'What needs to be done?'}
        bind:value={title} maxlength="250" disabled={busy} />
      <input type="datetime-local" aria-label={ru ? 'Срок' : 'Due time'} bind:value={date} disabled={busy} />
      <div class="actions">
        {#each [15, 60, 1440] as minutes}
          <button disabled={busy} on:click={() => { date = localDate(Date.now() + minutes * 60000) }}>
            {minutes === 15 ? (ru ? 'Через 15 мин' : 'In 15 min') : minutes === 60 ? (ru ? 'Через час' : 'In 1 hour') : (ru ? 'Через сутки' : 'In 24 hours')}
          </button>
        {/each}
      </div>
      <div class="actions">
        <button class="primary" disabled={busy || !title.trim() || !date} on:click={() => save(editing ?? null)}>
          {ru ? 'Сохранить' : 'Save'}
        </button>
        <button disabled={busy} on:click={() => { editing = undefined; error = '' }}>{ru ? 'Отмена' : 'Cancel'}</button>
      </div>
    </div>
  {/if}
  {#if error}<span role="alert">{error}</span>{/if}
  {#each pending as row (row._id)}
    {@const overdue = row.dueDate != null && row.dueDate <= now}
    <article>
      <strong>{row.title}</strong>
      <div class:overdue>
        {overdue ? (ru ? 'Просрочено · ' : 'Overdue · ') : ''}
        {row.dueDate != null ? formatter.format(row.dueDate) : (ru ? 'Без срока' : 'No due date')}
      </div>
      {#if !readonly && editing === undefined}
        <div class="actions">
          <button disabled={busy} on:click={() => save(row, true)}>{ru ? '✓ Выполнить' : '✓ Complete'}</button>
          <button disabled={busy} on:click={() => edit(row)}>{ru ? 'Перенести' : 'Reschedule'}</button>
        </div>
      {/if}
    </article>
  {/each}
  {#if done.length}
    <button aria-expanded={expanded} on:click={() => { expanded = !expanded }}>
      {expanded ? '▾' : '▸'} {ru ? 'Выполненные' : 'Completed'} · {done.length}
    </button>
    {#if expanded}
      {#each done as row (row._id)}
        <article>✓ {row.title} · {formatter.format(row.doneOn ?? 0)}</article>
      {/each}
    {/if}
  {/if}
</section>

<style>
  .reminders {
    grid-column: 1 / -1;
    width: 100%;
    min-width: 0;
    margin: .6rem 0;
    font-size: .8125rem;
    color: var(--theme-content-color);
    overflow-wrap: anywhere;
  }
  header, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: .3rem; }
  header { justify-content: space-between; }
  article, .editor { display: grid; gap: .4rem; border-top: 1px solid var(--divider-color); padding: .6rem 0; }
  input, button { padding: .35rem .5rem; border-radius: .35rem; background: var(--theme-button-hovered); color: inherit; }
  input { width: 100%; min-width: 0; border: 1px solid var(--divider-color); }
  button:enabled { cursor: pointer; }
  button:enabled:hover { text-decoration: underline; }
  button:disabled { opacity: .5; }
  .primary { font-weight: 600; }
  .overdue, [role=alert] { color: var(--negative-color, #d74747); font-weight: 600; }
</style>

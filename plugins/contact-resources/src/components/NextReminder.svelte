<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import type { NextReminderData } from '../dealReminders'

  export let reminder: NextReminderData
  export let stacked = false
  $: ru = $languageStore === 'ru'
  $: format = new Intl.DateTimeFormat(ru ? 'ru' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
</script>

<span class="next-reminder" class:stacked class:overdue={reminder.overdue} title={reminder.title}>
  {reminder.overdue ? (ru ? 'Просрочено' : 'Overdue') : (ru ? 'Напомнить' : 'Reminder')}
  {format.format(reminder.date)} · {reminder.title}
</span>

<style lang="scss">
  .next-reminder {
    margin: 0 .45rem;
    padding: .15rem .4rem;
    border-radius: .35rem;
    font-size: .75rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 0 1 auto;
    max-width: 20rem;
    background: var(--theme-button-hovered);
    color: var(--theme-content-color);
    &.stacked {
      display: block;
      width: fit-content;
      max-width: 100%;
      margin: .3rem 0 0;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    &.overdue { color: var(--negative-color, #d74747); background: rgba(215, 71, 71, .1); }
  }
</style>

<script context="module" lang="ts">
  import { dealReminders, NextReminder } from '@hcengineering/contact-resources'
  import { createQuery } from '@hcengineering/presentation'
  import tracker from '@hcengineering/tracker'

  // Search rows mount independently. Subscribe only while at least one issue is visible.
  const reminders = dealReminders(tracker.class.Issue, createQuery(true))
</script>

<script lang="ts">
  import type { Ref } from '@hcengineering/core'
  import type { Issue } from '@hcengineering/tracker'

  export let id: Ref<Issue>
  export let title: string
  $: reminder = $reminders.get(id)
</script>

<span class="issue-title">
  <span class="overflow-label" {title}>{title}</span>
  {#if reminder}
    <NextReminder {reminder} />
  {/if}
</span>

<style>
  .issue-title {
    display: flex;
    min-width: 0;
    flex-direction: column;
    align-items: flex-start;
    gap: .2rem;
  }
  .issue-title > span, .issue-title :global(.next-reminder) {
    max-width: 100%;
    margin: 0;
  }
</style>

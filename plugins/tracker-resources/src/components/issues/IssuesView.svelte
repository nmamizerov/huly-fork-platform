<script lang="ts">
  import { DocumentQuery, Ref, Space, WithLookup } from '@hcengineering/core'
  import { Asset, IntlString, translateCB } from '@hcengineering/platform'
  import { getName } from '@hcengineering/contact'
  import { createReminderList, filterReminders } from '../../reminderList'
  import { searchTracker, type ContactHit } from '../../contactSearch'
  import { getClient, ComponentExtensions } from '@hcengineering/presentation'
  import { Issue, TrackerEvents } from '@hcengineering/tracker'
  import { IModeSelector, languageStore, themeStore } from '@hcengineering/ui'
  import { ViewOptions, Viewlet } from '@hcengineering/view'
  import { openDoc, restrictionStore, FilterBar, SpaceHeader, ViewletContentView, ViewletSettingButton } from '@hcengineering/view-resources'
  import { onDestroy } from 'svelte'
  import tracker from '../../plugin'
  import CreateIssue from '../CreateIssue.svelte'

  export let space: Ref<Space> | undefined = undefined
  export let query: DocumentQuery<Issue> = {}
  export let title: IntlString | undefined = undefined
  export let label: string = ''
  export let icon: Asset | undefined = undefined
  export let modeSelectorProps: IModeSelector | undefined = undefined

  let viewlet: WithLookup<Viewlet> | undefined = undefined
  const viewlets: WithLookup<Viewlet>[] | undefined = undefined
  let viewOptions: ViewOptions | undefined

  let search = ''
  let searchQuery: DocumentQuery<Issue> = { ...query }
  const client = getClient()
  let contactHits: ContactHit[] = []
  let timer: ReturnType<typeof setTimeout>
  let generation = 0

  function updateSearchQuery (scope: DocumentQuery<Issue>, raw: string, encoded: string): void {
    const current = ++generation
    clearTimeout(timer)
    contactHits = []
    if (!encoded || raw.trim() !== encoded) {
      searchQuery = encoded ? { ...scope, $search: encoded } : { ...scope }
      return
    }
    timer = setTimeout(() => {
      void searchTracker(client, raw.trim(), encoded, scope).then(result => {
        if (generation !== current) return
        contactHits = result.contacts
        searchQuery = result.query
      }).catch(() => {
        if (generation === current) searchQuery = { ...scope, $search: encoded }
      })
    }, 180)
  }
  $: updateSearchQuery(query, search, search.trim())
  onDestroy(() => {
    generation++
    clearTimeout(timer)
  })
  const reminders = createReminderList()
  let reminderMode = 'all'
  let filteredQuery: DocumentQuery<Issue> = { ...searchQuery }
  $: resultQuery = filterReminders(filteredQuery, reminderMode, $reminders)
  $: ru = $languageStore === 'ru'

  $: if (title) {
    translateCB(title, {}, $themeStore.language, (res) => {
      label = res
    })
  }
</script>

<SpaceHeader
  _class={tracker.class.Issue}
  {icon}
  bind:viewlet
  bind:search
  showLabelSelector={$$slots.label_selector}
  viewletQuery={{ attachTo: tracker.class.Issue, variant: { $nin: ['subissue', 'component', 'milestone'] } }}
  {viewlets}
  {label}
  {space}
  {resultQuery}
  {modeSelectorProps}
>
  <svelte:fragment slot="header-tools">
    <select class="reminder-filter" class:active={reminderMode !== 'all'} bind:value={reminderMode}
      aria-label={ru ? 'Мои напоминания' : 'My reminders'}>
      <option value="all">{ru ? 'Все сделки' : 'All issues'}</option>
      <option value="none">{ru ? 'Без напоминаний' : 'No reminders'}</option>
      <option value="overdue">{ru ? 'С просроченными' : 'Overdue reminders'}</option>
    </select>
    <ViewletSettingButton bind:viewOptions bind:viewlet />
  </svelte:fragment>

  <svelte:fragment slot="label_selector">
    <slot name="label_selector" />
  </svelte:fragment>

  <svelte:fragment slot="type_selector">
    <slot name="type_selector" {viewlet} />
  </svelte:fragment>

  <svelte:fragment slot="actions">
    <ComponentExtensions
      extension={tracker.extensions.IssueListHeader}
      props={{ size: 'small', kind: 'tertiary', space }}
    />
  </svelte:fragment>
</SpaceHeader>
<FilterBar
  _class={tracker.class.Issue}
  {space}
  query={searchQuery}
  {viewOptions}
  on:change={(e) => (filteredQuery = e.detail)}
/>
<slot name="afterHeader" />
{#if contactHits.length}
  <div class="contact-results">
    {#each contactHits as hit (hit.contact._id)}
      <button disabled={$restrictionStore.disableNavigation} on:click={() => openDoc(client.getHierarchy(), hit.contact)}>
        <strong>{getName(client.getHierarchy(), hit.contact)}</strong>
        <span>{hit.value}</span>
      </button>
    {/each}
  </div>
{/if}
{#if viewlet && viewOptions}
  <ViewletContentView
    _class={tracker.class.Issue}
    {viewlet}
    query={resultQuery}
    {space}
    {viewOptions}
    createItemDialog={CreateIssue}
    createItemLabel={tracker.string.AddIssueTooltip}
    createItemEvent={TrackerEvents.IssuePlusButtonClicked}
    createItemDialogProps={{ shouldSaveDraft: true }}
  />
{/if}

<style lang="scss">
  .contact-results {
    display: flex;
    flex-shrink: 0;
    gap: .5rem;
    overflow-x: auto;
    padding: .5rem 1rem;
    button {
      display: flex;
      gap: .5rem;
      white-space: nowrap;
      border: 1px solid var(--divider-color);
      border-radius: .5rem;
      padding: .4rem .65rem;
      color: var(--theme-content-color);
      cursor: pointer;
      &:hover { background: var(--theme-button-hovered); }
    }
    span { color: var(--theme-caption-color); }
  }

  .reminder-filter {
    border: 1px solid var(--divider-color);
    border-radius: .4rem;
    color: var(--theme-content-color);
    background: var(--theme-bg-color);
    padding: .3rem;
    cursor: pointer;
    font-size: .8rem;
    max-width: 11rem;
  }
  .reminder-filter.active { color: var(--theme-caption-color); font-weight: 600; }
</style>

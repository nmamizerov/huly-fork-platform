<script lang="ts">
  import core, { type Class, type Doc, type Ref, type Space, type Status } from '@hcengineering/core'
  import { dealReminders } from '../dealReminders'
  import NextReminder from './NextReminder.svelte'
  import { trackerReferences } from '../contactSearch'
  import contact, { formatName, type Contact, type Organization, type Person } from '@hcengineering/contact'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import { type AnyComponent, Component, languageStore, showPopup } from '@hcengineering/ui'
  import { ObjectPresenter, openDoc, restrictionStore } from '@hcengineering/view-resources'

  export let object: Contact

  interface Deal extends Doc {
    title: string
    identifier: string
    kind: Ref<Doc>
    status: Ref<Status>
  }

  // Tracker is optional. Only query references declared on its issue types.
  const reminders = 'time:component:CrmReminders' as AnyComponent
  const issue = 'tracker:class:Issue' as Ref<Class<Deal>>
  const client = getClient()
  const hierarchy = client.getHierarchy()
  const model = client.getModel()
  const sources = trackerReferences(client, object._class).map(field => ({ ...field, query: createQuery() }))
  const nextByDeal = dealReminders(issue)
  const projectsQuery = createQuery()
  let projectNames = new Map<Ref<Space>, string>()
  let opening = false
  let failed = false
  $: ru = $languageStore === 'ru'

  async function createDeal (source: Contact): Promise<void> {
    opening = true
    failed = false
    try {
      const person = source._class === contact.class.Person
      const members = await client.findAll(contact.class.Member, person
        ? { contact: source._id as Ref<Person> }
        : { attachedTo: source._id as Ref<Organization> })
      const ids = [...new Set(members.map(m => person ? m.attachedTo : m.contact))]
      const choices = ids.length === 0 ? [] : (await client.findAll(contact.class.Contact, {
        _id: { $in: ids as Ref<Contact>[] }, _class: person ? contact.class.Organization : contact.class.Person
      })).map(doc => ({ id: doc._id, name: person ? doc.name : formatName(doc.name) }))
      if (source._id !== object._id) return
      showPopup('tracker:component:CreateIssue' as AnyComponent, {
        space: deals[0]?.space,
        shouldSaveDraft: false,
        dealSource: {
          [person ? 'person' : 'company']: source._id,
          name: person ? formatName(source.name) : source.name,
          choices
        }
      }, 'top')
    } catch (err) {
      console.error(err)
      failed = true
    } finally {
      opening = false
    }
  }

  let groups: Deal[][] = []
  function load (id: Ref<Doc>): void {
    groups = []
    sources.forEach(({ path, multiple, query }, i) => {
      query.query(issue, { [path]: multiple ? { $in: [id] } : id }, (rows) => { groups[i] = rows })
    })
  }
  $: load(object._id)
  $: deals = Array.from(new Map(groups.flat().map((row) => [row._id, row])).values())
    .sort((a, b) => b.modifiedOn - a.modifiedOn)
  $: projectsQuery.query(core.class.Space, { _id: { $in: [...new Set(deals.map(deal => deal.space))] } }, (projects) => {
    projectNames = new Map(projects.map(project => [project._id, project.name]))
  }, { projection: { _id: 1, name: 1 } })
</script>

{#key object._id}
  <Component is={reminders} props={{ object, readonly: $restrictionStore.readonly }} />
{/key}

{#if sources.length && (deals.length || !$restrictionStore.readonly)}
  <section class="deals">
    <header>
      <strong>{ru ? 'Сделки в трекере' : 'Tracker deals'} · {deals.length}</strong>
      {#if !$restrictionStore.readonly}
        <button class="create" disabled={opening} on:click={() => createDeal(object)}>
          {ru ? '+ Создать сделку' : '+ Create deal'}
        </button>
      {/if}
    </header>
    {#if failed}
      <span role="alert">{ru ? 'Не удалось загрузить связи' : 'Could not load linked contacts'}</span>
    {/if}
    {#each deals as deal (deal._id)}
      {@const reminder = $nextByDeal.get(deal._id)}
      {@const status = model.findAllSync(core.class.Status, { _id: deal.status })[0]}
      <button disabled={$restrictionStore.disableNavigation} on:click={() => openDoc(hierarchy, deal)}>
        <span>{deal.identifier}</span>
        <span class="title">
          {deal.title}
          {#if projectNames.has(deal.space)}
            <span class="project">{projectNames.get(deal.space)}</span>
          {/if}
          {#if reminder}
            <NextReminder {reminder} stacked />
          {/if}
        </span>
        {#if status}
          <ObjectPresenter _class={status._class} value={status} props={{ space: deal.space, taskType: deal.kind }} />
        {/if}
      </button>
    {/each}
  </section>
{/if}

<style lang="scss">
  .deals {
    margin: 1rem 0;
    width: 100%;
    max-height: 17rem;
    overflow: auto;
    font-size: .8125rem;
    header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: .5rem; }
    button.create {
      width: auto;
      border: none;
      color: var(--theme-content-color);
      padding: .4rem;
      border-radius: .35rem;
    }
    button {
      display: flex;
      width: 100%;
      align-items: center;
      gap: .75rem;
      padding: .6rem .25rem;
      border-top: 1px solid var(--divider-color);
      text-align: left;
      color: var(--theme-caption-color);
      &:enabled:hover { background: var(--theme-button-hovered); cursor: pointer; }
    }
    .project { display: block; margin-top: .2rem; font-size: .75rem; color: var(--global-secondary-TextColor); }
    .title { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--theme-content-color); }
  }
</style>

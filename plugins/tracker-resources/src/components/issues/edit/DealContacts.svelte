<script lang="ts">
  import contact, { type Contact, type Organization, type Person } from '@hcengineering/contact'
  import { DealParty, UserBox, UsersPopup } from '@hcengineering/contact-resources'
  import { type Doc, type Mixin, type Ref } from '@hcengineering/core'
  import { getAttribute, getClient, type KeyedAttribute } from '@hcengineering/presentation'
  import type { Issue } from '@hcengineering/tracker'
  import { Label, languageStore, showPopup } from '@hcengineering/ui'
  import { restrictionStore } from '@hcengineering/view-resources'
  import { companiesFor, ensureDealMembers } from '../../../dealMembers'

  export let issue: Issue
  export let mixin: Ref<Mixin<Doc>>
  export let primary: KeyedAttribute
  export let company: KeyedAttribute
  export let extra: KeyedAttribute
  export let readonly: boolean

  const client = getClient()
  let choices: Organization[] = []
  $: organization = getAttribute(client, issue, company) as Ref<Organization> | undefined
  let saving = false
  let failed = false
  $: ru = $languageStore === 'ru'
  $: disabled = readonly || saving || $restrictionStore.readonly
  $: main = getAttribute(client, issue, primary) as Ref<Person> | undefined
  $: others = [...new Set<Ref<Person>>(getAttribute(client, issue, extra) ?? [])].filter(id => id !== main)
  $: locked = disabled || extra.attr.readonly || extra.attr.automationOnly

  async function save (field: KeyedAttribute, value: Ref<Contact> | null | Ref<Person>[]): Promise<void> {
    if (disabled || field.attr.readonly || field.attr.automationOnly || (value == null && field.attr.required)) return
    saving = true
    failed = false
    const current = issue
    // A live query may still contain the previous reference when the write resolves.
    let org = (field.key === company.key ? value : organization) as Ref<Organization> | null
    const contactId = field.key === primary.key ? value as Ref<Person> | null : main
    const extras = field.key === extra.key ? value as Ref<Person>[] : others
    try {
      const patch: Record<string, unknown> = { [field.key]: value }
      const selected = field.key === primary.key ? contactId : extras.find(id => !others.includes(id))
      choices = []
      if (!org && selected && !company.attr.readonly && !company.attr.automationOnly) {
        const companies = await companiesFor(selected)
        if (!organization && companies.length === 1) {
          org = companies[0]._id
          patch[company.key] = org
        } else if (companies.length > 1) {
          choices = companies
        }
      }
      await client.updateMixin(current._id, current._class, current.space, mixin, patch)
      await ensureDealMembers(org, [contactId, ...extras])
    } catch (error) {
      failed = true
      console.error(error)
    } finally {
      saving = false
    }
  }

  function add (ev: MouseEvent): void {
    const current = issue._id
    showPopup(UsersPopup, {
      _class: contact.class.Person,
      preferredCompany: organization,
      ignoreUsers: main ? [main, ...others] : others,
      icon: contact.icon.Person,
      create: { component: contact.component.CreatePerson, label: contact.string.CreatePerson }
    }, ev.currentTarget as HTMLElement, (person?: Person) => {
      if (person && current === issue._id && person._id !== main && !others.includes(person._id)) {
        void save(extra, [...others, person._id])
      }
    })
  }
</script>

{#each [primary, company] as field}
  {@const isPerson = field === primary}
  {@const target = isPerson ? contact.class.Person : contact.class.Organization}
  {@const id = getAttribute(client, issue, field)}
  {@const blocked = disabled || field.attr.readonly || field.attr.automationOnly}
  <span class="labelOnPanel"><Label label={field.attr.label} /></span>
  {#key id}
    <UserBox
      _class={target}
      value={id}
      preferredCompany={isPerson ? organization : undefined}
      excluded={isPerson ? others : []}
      label={field.attr.label}
      allowDeselect={!field.attr.required}
      readonly={blocked}
      showNavigate={false}
      create={isPerson
        ? { component: contact.component.CreatePerson, label: contact.string.CreatePerson }
        : { component: contact.component.CreateOrganization, label: contact.string.CreateOrganization }}
      kind="link"
      width="100%"
      justify="left"
      on:change={(e) => save(field, e.detail)}
    />
    {#if id}
      <DealParty {target} {id} readonly={blocked} />
    {/if}
  {/key}
  {#if !isPerson && !organization && choices.length && !blocked}
    <div class="choices">
      <span>{ru ? 'Выберите компанию контакта' : 'Choose a company for this contact'}</span>
      {#each choices as org}
        <button on:click={() => save(company, org._id)}>{org.name}</button>
      {/each}
    </div>
  {/if}
  {#if isPerson}
    {#each others as person (person)}
      <div class="extra">
        <span>{ru ? 'Дополнительный контакт' : 'Additional contact'}</span>
        {#if !locked}
          <button on:click={() => save(extra, others.filter(id => id !== person))}>
            {ru ? 'Отвязать' : 'Unlink'}
          </button>
        {/if}
      </div>
      <DealParty target={contact.class.Person} id={person} readonly={locked} />
    {/each}
    {#if !locked}
      <button class="add" on:click={add}>{ru ? '+ Добавить контакт' : '+ Add contact'}</button>
    {/if}
  {/if}
{/each}
{#if failed}
  <span class="error" role="alert">{ru ? 'Не удалось сохранить все связи' : 'Could not save all links'}</span>
{/if}

<style>
  .choices { display: flex; flex-wrap: wrap; gap: .5rem; }
  .extra, .add, .error, .choices {
    grid-column: 1 / -1;
    font-size: .8125rem;
  }
  .extra {
    display: flex;
    justify-content: space-between;
    color: var(--theme-caption-color);
  }
  button { cursor: pointer; color: var(--theme-text-primary); }
  button:hover { text-decoration: underline; }
  .add { text-align: left; margin-bottom: .5rem; }
</style>

<script lang="ts">
  import contact, { combineName, getFirstName, getLastName, type Contact, type Person } from '@hcengineering/contact'
  import type { Class, Ref } from '@hcengineering/core'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import { EditBox } from '@hcengineering/ui'
  import { openDoc, restrictionStore } from '@hcengineering/view-resources'
  import { canEditPersonContactDetails } from '../utils'
  import ChannelsEditor from './ChannelsEditor.svelte'

  export let id: Ref<Contact>
  export let target: Ref<Class<Contact>>
  export let readonly: boolean

  const client = getClient()
  const query = createQuery()
  let party: Contact | undefined
  $: query.query(target, { _id: id }, (rows) => { party = rows[0] })
  $: person = target === contact.class.Person
  $: editable = !readonly && !$restrictionStore.readonly && party != null &&
    (!person || canEditPersonContactDetails(party as Person))

  let first = ''
  let last = ''
  let company = ''
  function resetName (item: Contact): void {
    first = getFirstName(item.name)
    last = getLastName(item.name)
    company = item.name
  }
  $: if (party) resetName(party)

  async function rename (item: Contact): Promise<void> {
    if (!editable || item._id !== id) return
    const name = person ? combineName(first.trim(), last.trim()) : company.trim()
    if (name.replace(/,/g, '').trim() === '' || name === item.name) {
      resetName(item)
      return
    }
    await client.update(item, { name })
  }
</script>

{#if party && party._id === id}
  {@const item = party}
  <div class="party">
    <div class="names">
      {#if person}
        <EditBox
          bind:value={first}
          disabled={!editable}
          placeholder={contact.string.PersonFirstNamePlaceholder}
          on:change={() => rename(item)}
        />
        <EditBox
          bind:value={last}
          disabled={!editable}
          placeholder={contact.string.PersonLastNamePlaceholder}
          on:change={() => rename(item)}
        />
      {:else}
        <EditBox
          bind:value={company}
          disabled={!editable}
          placeholder={contact.string.OrganizationNamePlaceholder}
          on:change={() => rename(item)}
        />
      {/if}
      {#if !$restrictionStore.disableNavigation}
        <button class="open" title={item.name} on:click={() => openDoc(client.getHierarchy(), item)}>↗</button>
      {/if}
    </div>
    <ChannelsEditor attachedTo={item._id} attachedClass={item._class} {editable} showValues />
  </div>
{/if}

<style lang="scss">
  .party {
    grid-column: 1 / -1;
    min-width: 0;
    padding: .5rem;
    margin-bottom: .5rem;
    border: 1px solid var(--divider-color);
    border-radius: .5rem;
  }
  .names {
    display: flex;
    gap: .25rem;
    align-items: center;
    margin-bottom: .375rem;
    :global(> *) { min-width: 0; }
  }
  .open {
    padding: .25rem;
    cursor: pointer;
    color: var(--theme-caption-color);
  }
</style>

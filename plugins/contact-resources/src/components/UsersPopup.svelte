<!--
// Copyright © 2020 Anticrm Platform Contributors.
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//
// See the License for the specific language governing permissions and
// limitations under the License.
-->
<script lang="ts">
  import contact, { Contact, getFirstName, getLastName, getName, Person } from '@hcengineering/contact'
  import type { Class, Doc, DocumentQuery, FindOptions, Ref } from '@hcengineering/core'
  import { type Asset, type IntlString, getEmbeddedLabel } from '@hcengineering/platform'
  import presentation, { getClient, ObjectCreate, ObjectPopup } from '@hcengineering/presentation'
  import { AnySvelteComponent, Label, languageStore } from '@hcengineering/ui'
  import UserInfo from './UserInfo.svelte'
  import { createEventDispatcher, onDestroy } from 'svelte'
  import { channelMatches } from '../contactSearch'

  export let _class: Ref<Class<Contact>>
  export let options: FindOptions<Contact> | undefined = undefined
  export let selected: Ref<Person> | undefined
  export let docQuery: DocumentQuery<Contact> | undefined = undefined
  export let multiSelect: boolean = false
  export let allowDeselect: boolean = false
  export let titleDeselect: IntlString | undefined = undefined
  export let placeholder: IntlString = presentation.string.Search
  export let selectedUsers: Ref<Person>[] = []
  export let ignoreUsers: Ref<Person>[] = []
  export let shadows: boolean = true
  export let icon: Asset | AnySvelteComponent | undefined = undefined
  export let create: ObjectCreate | undefined = undefined
  export let readonly = false

  const client = getClient()

  export let filter: (it: Doc) => boolean = (it) => {
    if (client.getHierarchy().hasMixin(it, contact.mixin.Employee)) {
      return client.getHierarchy().as(it, contact.mixin.Employee).active
    }
    return true
  }

  const hierarchy = getClient().getHierarchy()

  export let sort: (a: Doc, b: Doc) => number = (a, b) => {
    const aName = getName(hierarchy, a as Contact)
    const bName = getName(hierarchy, b as Contact)
    return aName.localeCompare(bName)
  }

  export let preferredCompany: Ref<Contact> | undefined = undefined
  $: channelSearch = _class === contact.class.Contact || _class === contact.class.Person || _class === contact.class.Organization
  $: hint = channelSearch && placeholder === presentation.string.Search
    ? getEmbeddedLabel($languageStore === 'ru' ? 'Имя, телефон, почта или Telegram' : 'Name, phone, email or Telegram')
    : placeholder
  let members = new Set<Ref<Doc>>()
  let hits = new Map<Ref<Doc>, string>()
  let input = ''
  let generation = 0
  let timer: ReturnType<typeof setTimeout>
  if (preferredCompany) {
    void client.findAll(contact.class.Member, { attachedTo: preferredCompany }).then(rows => {
      members = new Set(rows.map(row => row.contact))
    }).catch(console.error)
  }
  function searchChannels (text: string): void {
    input = text.trim()
    const request = ++generation
    clearTimeout(timer)
    hits = new Map()
    if (!input || !channelSearch) return
    timer = setTimeout(() => {
      void channelMatches(client, input).then(result => {
        if (request === generation) hits = result
      }).catch(console.error)
    }, 180)
  }
  onDestroy(() => { clearTimeout(timer); generation++ })
  $: extraIds = input ? [...hits.keys()] : [...members]
  function preferredSort (priority: Set<Ref<Doc>>, compare: typeof sort): typeof sort {
    return (a, b) => Number(priority.has(b._id)) - Number(priority.has(a._id)) || compare(a, b)
  }
  $: compare = preferredSort(members, sort)
  const dispatch = createEventDispatcher()

  $: _create =
    create !== undefined
      ? {
          ...create,
          update: (doc: Doc) => {
            const name = getFirstName((doc as Contact).name).split(' ')[0]
            return name.length > 0 ? name : getLastName((doc as Contact).name).split(' ')[0]
          }
        }
      : undefined
</script>

<ObjectPopup
  {_class}
  {options}
  {selected}
  {multiSelect}
  {allowDeselect}
  {titleDeselect}
  placeholder={hint}
  type={'object'}
  docQuery={readonly ? { ...docQuery, _id: { $in: selectedUsers } } : docQuery}
  {filter}
  sort={compare}
  {extraIds}
  on:search={(e) => searchChannels(e.detail)}
  groupBy={'_class'}
  bind:selectedObjects={selectedUsers}
  bind:ignoreObjects={ignoreUsers}
  {shadows}
  create={_create}
  on:update
  on:close
  on:changeContent
  on:created={(doc) => dispatch('close', doc.detail)}
  {readonly}
>
  <svelte:fragment slot="item" let:item={person}>
    <div class="flex-row-center flex-grow">
      {#if members.has(person._id)}
        <span class="member" title={$languageStore === 'ru' ? 'Участник компании' : 'Company member'}>★</span>
      {/if}
      <UserInfo size={'smaller'} value={person} {icon} />
      {#if hits.has(person._id)}<span class="match">{hits.get(person._id)}</span>{/if}
    </div>
  </svelte:fragment>

  <svelte:fragment slot="category" let:item={person}>
    {@const cl = hierarchy.getClass(person._class)}
    <div class="menu-group__header">
      <span class="overflow-label">
        <Label label={cl.label} />
      </span>
    </div>
  </svelte:fragment>
</ObjectPopup>

<style>
  .member { color: var(--theme-caption-color); margin-right: .4rem; }
  .match { margin-left: .5rem; color: var(--theme-caption-color); font-size: .75rem; overflow-wrap: anywhere; }
</style>

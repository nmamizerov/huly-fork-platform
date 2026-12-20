<!--
// Copyright © 2022 Hardcore Engineering Inc.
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
  import { DealParty, EmployeeBox, getPersonRefByPersonIdCb } from '@hcengineering/contact-resources'
  import core, { Class, ClassifierKind, Doc, Mixin, Ref, type RefTo } from '@hcengineering/core'
  import { AttributeBarEditor, createQuery, getAttribute, getClient, KeyedAttribute } from '@hcengineering/presentation'
  import contact, { type Contact, type Person } from '@hcengineering/contact'
  import tags from '@hcengineering/tags'
  import type { Issue } from '@hcengineering/tracker'
  import { type AnyComponent, Component, Label } from '@hcengineering/ui'
  import {
    getDocMixins,
    getFiltredKeys,
    isCollectionAttr,
    ObjectBox,
    restrictionStore
  } from '@hcengineering/view-resources'

  import tracker from '../../../plugin'
  import { additionalContacts } from '../../../dealMembers'
  import DealContacts from './DealContacts.svelte'
  import ComponentEditor from '../../components/ComponentEditor.svelte'
  import MilestoneEditor from '../../milestones/MilestoneEditor.svelte'
  import AssigneeEditor from '../AssigneeEditor.svelte'
  import DueDateEditor from '../DueDateEditor.svelte'
  import PriorityEditor from '../PriorityEditor.svelte'
  import RelationEditor from '../RelationEditor.svelte'
  import StatusEditor from '../StatusEditor.svelte'
  import notification from '@hcengineering/notification'

  export let issue: Issue
  export let showAllMixins: boolean = false
  const reminders = 'time:component:CrmReminders' as AnyComponent
  export let readonly = false

  const query = createQuery()
  let showIsBlocking = false
  let blockedBy: Doc[]
  $: query.query(tracker.class.Issue, { blockedBy: { _id: issue._id, _class: issue._class } }, (result) => {
    blockedBy = result
    showIsBlocking = result.length > 0
  })

  const client = getClient()
  const hierarchy = client.getHierarchy()
  const ignoreKeys = [
    'title',
    'description',
    'priority',
    'status',
    'number',
    'assignee',
    'component',
    'dueDate',
    'milestone',
    'relations',
    'blockedBy',
    'identifier'
  ]

  let keys: KeyedAttribute[] = []

  function updateKeys (_class: Ref<Class<Issue>>, ignoreKeys: string[]): void {
    const filtredKeys = getFiltredKeys(hierarchy, _class, ignoreKeys)
    keys = filtredKeys.filter((key) => !isCollectionAttr(hierarchy, key))
  }

  let mixins: Mixin<Doc>[] = []

  $: _mixins = getDocMixins(issue, showAllMixins)

  $: mixins = _mixins.find((p) => p._id === notification.mixin.Collaborators)
    ? _mixins
    : [..._mixins, hierarchy.getClass(notification.mixin.Collaborators)]

  const allowedCollections = ['collaborators']

  function partyTarget ({ attr }: KeyedAttribute): Ref<Class<Contact>> | undefined {
    if (!attr.isCustom || attr.type._class !== core.class.RefTo) return
    const target = (attr.type as RefTo<Contact>).to
    if (target === contact.class.Person || target === contact.class.Organization) return target
  }

  function getDealFields (fields: KeyedAttribute[]) {
    const extra = fields.find(f => f.key === additionalContacts && f.attr.type._class === core.class.ArrOf)
    const primary = fields.find(f => partyTarget(f) === contact.class.Person)
    const company = fields.find(f => partyTarget(f) === contact.class.Organization)
    if (primary && company && extra) return { primary, company, extra }
  }

  function getMixinKeys (mixin: Ref<Mixin<Doc>>): KeyedAttribute[] {
    const mixinClass = hierarchy.getClass(mixin)
    const filtredKeys = getFiltredKeys(
      hierarchy,
      mixin,
      [],
      hierarchy.isMixin(mixinClass.extends as Ref<Class<Doc>>) ? mixinClass.extends : issue._class
    )
    return filtredKeys
      .filter((key) => !isCollectionAttr(hierarchy, key) || allowedCollections.includes(key.key))
      .sort((a, b) => Number(partyTarget(b) != null) - Number(partyTarget(a) != null))
  }

  $: updateKeys(issue._class, ignoreKeys)
  let creatorPersonRef: Ref<Person> | undefined
  $: if (issue.createdBy !== undefined) {
    getPersonRefByPersonIdCb(issue.createdBy, (ref) => {
      creatorPersonRef = ref ?? undefined
    })
  } else {
    creatorPersonRef = undefined
  }
</script>

<div class="popupPanel-body__aside-grid">
  {#if issue.template?.template}
    <span class="labelOnPanel">
      <Label label={tracker.string.IssueTemplate} />
    </span>
    <ObjectBox
      _class={tracker.class.IssueTemplate}
      value={issue.template?.template}
      size={'small'}
      kind={'link'}
      width={'100%'}
      label={tracker.string.NoIssueTemplate}
      icon={tracker.icon.Issues}
      searchField={'title'}
      allowDeselect={true}
      showNavigate={false}
      readonly
      docProps={{ disabled: true }}
    />
  {/if}

  <span class="labelOnPanel">
    <Label label={tracker.string.Status} />
  </span>

  <StatusEditor value={issue} size={'medium'} iconSize={'small'} shouldShowLabel isEditable={!readonly} />

  {#if issue.blockedBy?.length}
    <span class="labelTop">
      <Label label={tracker.string.BlockedBy} />
    </span>
    <RelationEditor value={issue} type="blockedBy" {readonly} disabled={$restrictionStore.disableNavigation} />
  {/if}
  {#if showIsBlocking}
    <span class="labelTop">
      <Label label={tracker.string.Blocks} />
    </span>
    <RelationEditor
      value={issue}
      type="isBlocking"
      {blockedBy}
      {readonly}
      disabled={$restrictionStore.disableNavigation}
    />
  {/if}
  {#if issue.relations?.length}
    <span class="labelTop">
      <Label label={tracker.string.Related} />
    </span>
    <RelationEditor value={issue} type="relations" {readonly} disabled={$restrictionStore.disableNavigation} />
  {/if}

  <span class="labelOnPanel">
    <Label label={tracker.string.Priority} />
  </span>
  <PriorityEditor value={issue} size={'medium'} shouldShowLabel isEditable={!readonly} width={'100%'} />

  <span class="labelOnPanel">
    <Label label={core.string.CreatedBy} />
  </span>
  <EmployeeBox
    value={creatorPersonRef}
    label={core.string.CreatedBy}
    kind={'link'}
    size={'medium'}
    avatarSize={'card'}
    width={'100%'}
    showNavigate={false}
    readonly
  />

  <span class="labelOnPanel">
    <Label label={tracker.string.Assignee} />
  </span>
  <AssigneeEditor object={issue} size={'medium'} avatarSize={'card'} width="100%" {readonly} />

  <span class="labelTop">
    <Label label={tracker.string.Labels} />
  </span>
  <Component
    is={tags.component.TagsAttributeEditor}
    props={{ object: issue, label: tracker.string.AddLabel, readonly }}
  />

  <div class="divider" />

  <span class="labelOnPanel">
    <Label label={tracker.string.Component} />
  </span>
  <ComponentEditor value={issue} space={issue.space} size={'medium'} isEditable={!readonly} />

  <span class="labelOnPanel">
    <Label label={tracker.string.Milestone} />
  </span>
  <MilestoneEditor value={issue} space={issue.space} size={'medium'} isEditable={!readonly} />

  {#if issue.dueDate !== null}
    <div class="divider" />

    <span class="labelOnPanel">
      <Label label={tracker.string.DueDate} />
    </span>
    <DueDateEditor value={issue} width={'100%'} editable={!readonly} />
  {/if}

  {#if keys.length > 0}
    <div class="divider" />
    {#each keys as key (typeof key === 'string' ? key : key.key)}
      <AttributeBarEditor
        {readonly}
        {key}
        identifier={issue.identifier}
        _class={issue._class}
        object={issue}
        showHeader={true}
        size={'medium'}
      />
    {/each}
  {/if}

  {#key issue._id}
    <Component is={reminders} props={{ object: issue, readonly: readonly || $restrictionStore.readonly }} />
  {/key}
  {#each mixins as mixin}
    {@const mixinKeys = getMixinKeys(mixin._id)}
    {@const deal = getDealFields(mixinKeys)}
    {@const otherKeys = deal ? mixinKeys.filter(k => !Object.values(deal).includes(k)) : mixinKeys}
    {#if mixinKeys.length}
      <div class="divider" />
      {#if deal}
        {#key issue._id}
          <DealContacts {issue} mixin={mixin._id} {...deal} {readonly} />
        {/key}
      {/if}
      {#each otherKeys as key (typeof key === 'string' ? key : key.key)}
        {@const target = partyTarget(key)}
        {@const id = target && getAttribute(client, issue, key)}
        <AttributeBarEditor
          {key}
          identifier={issue.identifier}
          _class={mixin._id}
          {readonly}
          object={hierarchy.as(issue, mixin._id)}
          showHeader={true}
          size={'medium'}
        />
        {#if target && id}
          {#key id}
            <DealParty {target} {id} readonly={readonly || key.attr.readonly || key.attr.automationOnly} />
          {/key}
        {/if}
      {/each}
    {/if}
  {/each}
</div>

<script lang="ts">
  import type { Issue } from '@hcengineering/tracker'
  import type { IconSize } from '@hcengineering/ui'
  import { statusStore } from '@hcengineering/view-resources'
  import IssueStatusIcon from './IssueStatusIcon.svelte'

  export let status: Issue['status']
  export let space: Issue['space']
  export let kind: Issue['kind']
  export let size: IconSize = 'small'

  $: value = $statusStore.byId.get(status)
</script>

{#if value}
  <span class="flex-row-center" title={value.name}>
    <IssueStatusIcon {value} {space} taskType={kind} {size} />
    <span class="stage ml-1 overflow-label">{value.name}</span>
  </span>
{/if}

<style>
  .stage {
    max-width: 12rem;
    color: var(--theme-content-color);
    font-size: 0.8125rem;
  }
</style>

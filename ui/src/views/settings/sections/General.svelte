<script lang="ts">
  import type { SettingsSectionProps } from '$app/registry';

  import { UPDATES } from '../copy/general';
  import SectionForm from '../SectionForm.svelte';
  import Updates from '../Updates.svelte';

  let props: SettingsSectionProps = $props();
</script>

<SectionForm sectionId="general" {...props} skip={['app.dark_theme', 'app.light_theme']}>
  {#snippet inGroup(group: string)}
    {#if props.layer === 'global' && group === UPDATES}<Updates />{/if}
  {/snippet}
</SectionForm>

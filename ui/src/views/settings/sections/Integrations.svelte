<script lang="ts">
  // Settings › Integrations: Accounts, Tools, Plugins, Triggers and Editors on one page (DIRECTION §9).
  import type { SettingsSectionProps } from '$app/registry';

  import { PAGE_PARTS } from '../lib/sections';
  import Parts from '../Parts.svelte';

  let props: SettingsSectionProps = $props();
</script>

<Parts ids={PAGE_PARTS.integrations!} {...props} />

<script lang="ts">
  // Settings › Advanced: Performance, Health and Linux graphics (Linux only) (DIRECTION §9).
  import type { SettingsSectionProps } from '$app/registry';

  import { PAGE_PARTS, SECTION_BLURB } from '../lib/sections';
  import Parts from '../Parts.svelte';

  let props: SettingsSectionProps = $props();
</script>

<Parts ids={PAGE_PARTS.advanced!} blurb={SECTION_BLURB.advanced} {...props} />

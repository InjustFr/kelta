<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';

  import { currentPlatform, formatChord } from './format';

  interface Props {
    question: string;
    /** The chord that confirms (pressed again). */
    chord: string;
  }

  let { question, chord }: Props = $props();
  const keys = $derived(formatChord(chord).join(currentPlatform() === 'macos' ? '' : '+'));
</script>

<span class="k-inline-confirm" role="status" data-testid="inline-confirm"
  >{t('{question} {keys} again, Esc to keep', { question, keys })}</span
>

<style>
  .k-inline-confirm {
    min-width: 0;
    overflow: hidden;
    color: var(--k-danger);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>

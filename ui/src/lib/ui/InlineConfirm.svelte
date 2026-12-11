<script lang="ts" module>
  import { t } from '$lib/i18n/index.svelte';

  import { currentPlatform, formatChord } from './format';

  const keysOf = (chord: string) => formatChord(chord).join(currentPlatform() === 'macos' ? '' : '+');

  export function confirmSentence(question: string, chord: string): string {
    return `${question} ${t('{keys} again, Esc to keep', { keys: keysOf(chord) })}`;
  }
</script>

<script lang="ts">
  interface Props {
    question: string;
    chord: string;
  }

  let { question, chord }: Props = $props();
  const keys = $derived(keysOf(chord));
</script>

<span class="k-inline-confirm" aria-hidden="true" data-testid="inline-confirm"
  ><span class="q">{question}</span><span class="tail">{t('{keys} again, Esc to keep', { keys })}</span></span
>

<style>
  .k-inline-confirm {
    display: flex;
    min-width: 0;
    gap: var(--k-s1);
    color: var(--k-danger);
    white-space: nowrap;
  }
  .q {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tail {
    flex: none;
  }
</style>

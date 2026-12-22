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
    /** The part of `question` that may end with an ellipsis; the words around it are never cut. */
    what?: string;
  }

  let { question, chord, what }: Props = $props();
  const keys = $derived(keysOf(chord));
  const at = $derived(what ? question.indexOf(what) : -1);
</script>

<span class="k-inline-confirm" aria-hidden="true" data-testid="inline-confirm"
  >{#if what && at >= 0}<span class="q split"
      ><span class="fixed">{question.slice(0, at)}</span><span class="what">{what}</span><span class="fixed"
        >{question.slice(at + what.length)}</span
      ></span
    >{:else}<span class="q">{question}</span>{/if}<span class="tail"
    >{t('{keys} again, Esc to keep', { keys })}</span
  ></span
>

<style>
  .k-inline-confirm {
    display: flex;
    min-width: 0;
    gap: var(--k-s1);
    color: var(--k-danger);
    white-space: nowrap;
  }
  .q,
  .what {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .split {
    display: flex;
  }
  .fixed {
    flex: none;
    white-space: pre;
  }
  .tail {
    flex: none;
  }
</style>

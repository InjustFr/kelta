<script lang="ts">
  import { currentPlatform, formatChord } from './format';

  interface Props {
    chord: string;
    platform?: 'macos' | 'linux';
  }

  let { chord, platform }: Props = $props();
  const os = $derived(platform ?? currentPlatform());
  const text = $derived(formatChord(chord, os).join(os === 'macos' ? '' : '+'));
</script>

<kbd class="k-kbd" aria-label={chord}>{text}</kbd>

<style>
  .k-kbd {
    display: inline-block;
    min-width: 18px;
    padding: 0 4px;
    border: 1px solid var(--k-border);
    border-radius: var(--k-radius-sm);
    color: var(--k-fg-subtle);
    font-size: var(--k-font-size-xs);
    font-weight: var(--k-weight-strong);
    text-align: center;
    line-height: 16px;
  }
</style>

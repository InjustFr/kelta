<script lang="ts">
  // Mod+J's HUD (ticket #136).
  import { hud } from './hud.svelte';
</script>

{#if hud.text}
  <div class="hud" role="status" data-testid="jump-hud">
    <span>{hud.text}</span>
  </div>
{/if}

<style>
  .hud {
    position: fixed;
    top: var(--k-space-5);
    left: 50%;
    transform: translateX(-50%);
    z-index: var(--k-z-toast);
    display: flex;
    gap: var(--k-space-4);
    align-items: center;
    padding: var(--k-space-2) var(--k-space-4);
    border-radius: var(--k-radius-lg);
    background: var(--k-bg-float);
    box-shadow: var(--k-shadow);
    color: var(--k-fg);
    font-size: var(--k-font-size-sm);
    pointer-events: none;
  }
</style>

<script lang="ts">
  import { effectiveChords } from '$lib/keys/manager';
  import { settings, toasts } from '$lib/stores';
  import { fadeMove, glide, Toast } from '$lib/ui';

  import { viewKey } from './nav';

  // The key that runs the last toast's action is printed on that toast's button (FLOW §7.1).
  const runLastKey = $derived(effectiveChords('toast.run_last', settings.value()?.keys ?? null)[0] ?? null);
  // Info toasts belong to the view they were raised in: leaving it closes them.
  toasts.where = viewKey;
  $effect(() => {
    const view = viewKey();
    if (view) toasts.leave(view);
  });
  const undoKey = $derived(effectiveChords('page.undo', settings.value()?.keys ?? null)[0] ?? null);
  const lastId = $derived(toasts.lastActionable?.id ?? null);
</script>

<div class="toasts" aria-live="polite" data-testid="toasts">
  {#each toasts.list as entry (entry.id)}
    <!-- A toast slides in from the edge (Toast's CSS), fades out, and the stack closes up (#398). -->
    <div
      role="presentation"
      animate:glide
      onmousedown={(e) => {
        if ((e.target as Element).closest('button')) e.preventDefault();
      }}
      out:fadeMove={{ x: 16 }}
      onpointerenter={() => toasts.pause(entry.id)}
      onpointerleave={(e) => {
        if (!e.currentTarget.contains(document.activeElement)) toasts.resume(entry.id);
      }}
      onfocusin={() => toasts.pause(entry.id)}
      onfocusout={(e) => {
        if (!e.currentTarget.matches(':hover') && !e.currentTarget.contains(e.relatedTarget as Node | null))
          toasts.resume(entry.id);
      }}
    >
      <Toast
        toast={entry.toast}
        ondismiss={() => toasts.dismiss(entry.id)}
        onaction={() => void toasts.run(entry.id)}
        onsecondary={() => void toasts.run(entry.id, true)}
        kbd={entry.id === toasts.undoId ? undoKey : entry.id === lastId ? runLastKey : null}
      />
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: var(--k-space-5);
    top: calc(var(--k-h-app-header) + var(--k-h-header) + var(--k-space-3));
    z-index: var(--k-z-toast);
    display: flex;
    flex-direction: column;
    gap: var(--k-space-3);
    pointer-events: none;
  }

  :global(.shell:has([data-testid='key-footer'])) .toasts {
    top: auto;
    bottom: calc(28px + var(--k-space-3));
  }

  @media not all and (min-width: 1280px) and (min-height: 700px) {
    :global(.shell:has([data-testid='session-ship'])) .toasts {
      bottom: calc(28px + 56px + var(--k-space-3));
    }
  }

  @media (min-width: 1280px) and (min-height: 700px) {
    :global(.shell:has([data-testid='session-ship'])) .toasts {
      right: calc(340px + var(--k-space-5));
    }
  }

  .toasts > :global(*) {
    pointer-events: auto;
  }
</style>

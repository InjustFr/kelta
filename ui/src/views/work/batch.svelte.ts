import type { ProjectId, TicketRef } from '$lib/gen';
import { sessions, settings, ui, work } from '$lib/stores';
import { ticketKey } from '$lib/stores/tickets.svelte';

export interface Marked {
  ref: TicketRef;
  projectId: ProjectId | null;
}

class Batch {
  marked = $state<Record<string, Marked>>({});
  #panes = 0;

  /** A focused pane that marks tickets registers itself; call the result when it leaves. */
  show(): () => void {
    this.#panes++;
    return () => void this.#panes--;
  }

  get onScreen(): boolean {
    return this.#panes > 0;
  }

  has(ref: TicketRef): boolean {
    return ticketKey(ref) in this.marked;
  }

  toggle(ref: TicketRef, projectId: ProjectId | null): void {
    const key = ticketKey(ref);
    const { [key]: had, ...rest } = this.marked;
    this.marked = had ? rest : { ...rest, [key]: { ref, projectId } };
  }

  clear(): void {
    this.marked = {};
  }

  get list(): Marked[] {
    return Object.values(this.marked);
  }
}

export const batch = new Batch();

export function batchKey(
  e: KeyboardEvent,
  ticket: { ref: TicketRef; projectId: ProjectId | null } | null,
): boolean {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey) {
    if (batch.list.length > 0) ui.openSheet('start_batch');
    return true;
  }
  if (e.key !== 'b' || e.metaKey || e.ctrlKey || e.altKey || !ticket) return false;
  batch.toggle(ticket.ref, ticket.projectId);
  return true;
}

export function claudeSlots(): { live: number; max: number; queued: number } {
  return {
    live: sessions.all.filter((s) => s.kind.type === 'claude' && s.lifecycle === 'live').length,
    max: settings.value()?.claude.max_live ?? 4,
    queued: work.all.filter((w) => w.state.kind === 'queued').length,
  };
}

export function startsNow(n: number, live: number, max: number): number {
  return max === 0 ? n : Math.max(0, Math.min(n, max - live));
}

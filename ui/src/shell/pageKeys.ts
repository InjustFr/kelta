import { registerAction, type ActionHandler } from '$lib/actions';

/** A page's handlers of the one key map (#661) while it shows: `$effect(() => pageKeys({...}))`. */
export function pageKeys(handlers: Record<string, ActionHandler>): () => void {
  const offs = Object.entries(handlers).map(([id, fn]) => registerAction(id, fn));
  return () => offs.forEach((off) => off());
}

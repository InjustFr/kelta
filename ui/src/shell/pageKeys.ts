import { registerAction, type ActionHandler } from '$lib/actions';

export function pageKeys(handlers: Record<string, ActionHandler>): () => void {
  const offs = Object.entries(handlers).map(([id, fn]) => registerAction(id, fn));
  return () => offs.forEach((off) => off());
}

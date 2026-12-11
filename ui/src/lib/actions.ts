import { ACTIONS, PLUGIN_COMMAND_PREFIX, type ActionId, type ActionMeta } from '$lib/gen/actions';

export type ActionArgs = Record<string, unknown> | undefined;
export type ActionHandler = (args?: ActionArgs) => void | Promise<void>;

const handlers = new Map<string, ActionHandler>();

export function registerAction(id: ActionId | string, handler: ActionHandler): () => void {
  if (handlers.has(id)) console.warn(`[kelta] action ${id} registered twice; replacing`);
  handlers.set(id, handler);
  return () => {
    if (handlers.get(id) === handler) handlers.delete(id);
  };
}

export function hasAction(id: string): boolean {
  return (
    handlers.has(id) || (id.startsWith(PLUGIN_COMMAND_PREFIX) && handlers.has(`${PLUGIN_COMMAND_PREFIX}*`))
  );
}

export async function dispatch(id: ActionId | string, args?: ActionArgs): Promise<boolean> {
  const direct = handlers.get(id);
  if (direct) {
    await direct(args);
    return true;
  }
  if (id.startsWith(PLUGIN_COMMAND_PREFIX)) {
    const generic = handlers.get(`${PLUGIN_COMMAND_PREFIX}*`);
    if (generic) {
      await generic({ ...(args ?? {}), command_id: id.slice(PLUGIN_COMMAND_PREFIX.length) });
      return true;
    }
  }
  return false;
}

export function actionMeta(id: string): ActionMeta | null {
  return ACTIONS.find((a) => a.id === id) ?? null;
}

export function clearActionsForTests(): void {
  handlers.clear();
}

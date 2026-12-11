import { SvelteMap } from 'svelte/reactivity';

import type { PendingSteer } from './steer';

const pending = new SvelteMap<string, PendingSteer>();

export const pendingOf = (runId: string): PendingSteer | undefined => pending.get(runId);
export const beginSteer = (p: PendingSteer): void => void pending.set(p.run_id, p);
export const endSteer = (runId: string): void => void pending.delete(runId);

export const steerUi = $state<{ close: (() => void) | null }>({ close: null });

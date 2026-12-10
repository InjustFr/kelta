// The tracker views' five line stations (#650); Home's lanes draw a workflow's own steps instead.
export const LINE_STAGES = ['plan', 'build', 'review', 'ship', 'done'] as const;
export type LineStage = (typeof LINE_STAGES)[number];
export type LineState = 'working' | 'needs' | 'failed' | 'merged' | 'released' | 'paused' | 'ended';

export const trackBox = (compact: boolean): { W: number; x0: number } =>
  compact ? { W: 200, x0: 20 } : { W: 280, x0: 28 };

export function stationPitch(count: number, compact: boolean): number {
  const { W, x0 } = trackBox(compact);
  return count > 1 ? (W - 2 * x0) / (count - 1) : 0;
}

export const stationX = (k: number, count: number, compact: boolean): number =>
  trackBox(compact).x0 + k * stationPitch(count, compact);

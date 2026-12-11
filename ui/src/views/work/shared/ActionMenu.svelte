<script lang="ts" module>
  export interface RowAction {
    id: string;
    label: string;
    key?: string;
    reason?: string | null;
    run: () => unknown;
  }

  export function below(e: Event): { x: number; y: number } {
    return under(e.currentTarget as Element | null);
  }

  export function under(el: Element | null | undefined): { x: number; y: number } {
    const r = el?.getBoundingClientRect();
    return { x: r?.left ?? 0, y: (r?.bottom ?? 0) + 2 };
  }
</script>

<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { Menu } from '$lib/ui';

  interface Props {
    actions: readonly RowAction[];
    x: number;
    y: number;
    lit?: boolean;
    onclose: () => void;
  }

  let { actions, x, y, lit = false, onclose }: Props = $props();
</script>

<Menu
  items={actions.map((a) => ({
    id: a.id,
    label: a.label,
    kbd: a.key,
    reason: a.reason,
  }))}
  {x}
  {y}
  {lit}
  label={t('More actions')}
  onselect={(id) => void actions.find((a) => a.id === id)?.run()}
  {onclose}
/>

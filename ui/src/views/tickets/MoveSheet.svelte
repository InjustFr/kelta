<script lang="ts">
  import type { SheetProps } from '$app/registry';
  import type { ProjectId, Ticket } from '$lib/gen';

  import StatusPicker from './StatusPicker.svelte';

  let { ticket, onclose }: SheetProps & { ticket: Ticket; project_id?: ProjectId | null } = $props();
</script>

<StatusPicker tickets={[ticket]} {onclose} />

import type { TicketField } from '$lib/gen';

export const fieldText = (f: TicketField): string => (f.label ? `${f.label}: ${f.value}` : f.value);

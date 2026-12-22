<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { trackerSearch } from '$lib/ipc/commands';
  import type { TicketItem } from '$lib/gen';
  import { settings } from '$lib/stores';
  import { fold } from '$lib/text';

  import { rank } from './fuzzy';
  import Picker from './Picker.svelte';
  import {
    buildItems,
    GROUP_ORDER,
    itemText,
    newWorkItem,
    parseQuery,
    projectItems,
    recentItems,
    rememberRecent,
    ticketItems,
    type PaletteItem,
  } from './sources';

  interface Props {
    initialQuery?: string;
    projectsOnly?: { placeholder?: string; onpick: (id: string) => void };
    onclose: () => void;
  }

  let { initialQuery = '', projectsOnly, onclose }: Props = $props();

  // svelte-ignore state_referenced_locally
  let query = $state(initialQuery);
  let hits = $state<TicketItem[]>([]);
  let searching = $state(false);
  let settledFor = $state('');
  let seq = 0;

  void settings.loadSchema();

  const base = $derived(projectsOnly ? projectItems(projectsOnly.onpick) : buildItems());
  const parsed = $derived(parseQuery(query));
  const wantsTickets = $derived(
    !projectsOnly && settings.trackerViews && (!parsed.groups || parsed.groups.includes('Tickets')),
  );

  const searchPending = $derived(wantsTickets && parsed.text.length >= 2 && settledFor !== parsed.text);

  const results = $derived.by((): PaletteItem[] => {
    const { groups, text: q } = parsed;
    const pool = groups ? base.filter((i) => groups.includes(i.group)) : base;
    const local = rank(pool, q, itemText, 60).sort(
      (a, b) => Number(a.missing === true) - Number(b.missing === true),
    );
    const word = fold(t('Settings'));
    const open = local.findIndex((i) => i.id === 'action:settings.open');
    if (open > 0 && q.length >= 4 && word.startsWith(fold(q))) local.unshift(...local.splice(open, 1));
    if (q === '') {
      local.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
      return groups || projectsOnly ? local : [...recentItems(base), ...local];
    }
    const found = [...local, ...(wantsTickets ? ticketItems(hits) : [])];
    if (found.length > 0 || groups || projectsOnly || searchPending) return found;
    return [newWorkItem(q)];
  });

  $effect(() => {
    const q = parsed.text;
    hits = [];
    settledFor = '';
    if (q.length < 2 || !wantsTickets) {
      searching = false;
      return;
    }
    const mine = ++seq;
    const timer = setTimeout(async () => {
      searching = true;
      try {
        const found = await trackerSearch({ scope: { kind: 'all' }, text: q });
        if (mine === seq) hits = found.slice(0, 20);
      } catch {
      } finally {
        if (mine === seq) {
          searching = false;
          settledFor = q;
        }
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      seq++;
    };
  });

  function pick(id: string, alt = false): void {
    const item = results.find((r) => r.id === id);
    if (!projectsOnly) onclose();
    const picked = id.replace(/^recent:/, '');
    if (base.some((b) => b.id === picked && b.group === 'Actions')) rememberRecent(picked);
    if (item) void Promise.resolve((alt && item.open ? item.open : item.run)());
  }
</script>

<Picker
  title={projectsOnly ? t('Choose a project') : t('Command palette')}
  placeholder={projectsOnly
    ? (projectsOnly.placeholder ?? t('Project name…'))
    : t('Search work, actions and settings')}
  items={results.map((r) => ({
    id: r.id,
    label: r.label,
    detail: r.detail,
    icon: r.icon,
    kbd: r.kbd,
    project: r.project,
    group: projectsOnly ? undefined : r.group,
    state: r.state,
    word: r.word,
    value: r.value,
    checked: r.checked,
  }))}
  {query}
  onquery={(q) => (query = q)}
  onpick={pick}
  {onclose}
  busy={searching}
  testid="palette"
  empty={projectsOnly ? t('No matching project') : `Nothing matches "${query}".`}
/>

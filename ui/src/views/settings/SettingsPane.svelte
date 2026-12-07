<script lang="ts">
  // Settings pane (Mod+,): section list with its search on top (typing "changed" lists Changed by you),
  // the schema-generated forms and a raw "Edit settings file" mode per layer (#586: no toolbar).
  import { msg, t, tn } from '$lib/i18n/index.svelte';
  import {
    settingsSections,
    type PaneProps,
    type SettingsSection,
    type SettingsSectionId,
    type SettingsSectionProps,
  } from '$app/registry';
  import type { ValidationIssue } from '$lib/gen';
  import { dispatch } from '$lib/actions';
  import * as ipc from '$lib/ipc/commands';
  import { projects, settings as settingsStore, toasts } from '$lib/stores';
  import Badge from '$lib/ui/Badge.svelte';
  import Button from '$lib/ui/Button.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import Icon from '$lib/ui/Icon.svelte';
  import IconButton from '$lib/ui/IconButton.svelte';
  import Kbd from '$lib/ui/Kbd.svelte';
  import Spinner from '$lib/ui/Spinner.svelte';
  import { currentPlatform } from '$lib/ui/format';
  import { macKeymap } from '$lib/ui/keymap.svelte';
  import { tick, untrack, type Component } from 'svelte';

  import { noteRecent } from '../../shell/jumplist';

  import { takeChangedRequest, takeKeyRequest, takeTomlRequest } from './actions';
  import EditToml from './EditToml.svelte';
  import Field from './fields/Field.svelte';
  import { fileKey, provideEditor, readLayerFiles, SettingsEditor } from './lib/editor.svelte';
  import { effectiveBindings } from './lib/chords';
  import { isRecord } from './lib/paths';
  import { repoRelevant } from './lib/schema';
  import {
    buildSearchIndex,
    changedSettings,
    isInline,
    resettable,
    searchSettings,
    type ChangedRow,
    type SearchEntry,
    type SearchHit,
  } from './lib/search';
  import { pageOf, SECTION_GROUPS, sectionLabel, sectionShown } from './lib/sections';
  import { health } from './lib/health.svelte';
  import RepoTrust from './RepoTrust.svelte';

  let { projectId, content }: PaneProps<'settings'> = $props();

  const tomlProject = takeTomlRequest();
  const initialTarget = () => ({
    layer: typeof tomlProject === 'string' ? ('project' as const) : ('global' as const),
    projectId: typeof tomlProject === 'string' ? tomlProject : projectId !== 'home' ? projectId : null,
  });
  const editor = provideEditor(new SettingsEditor(initialTarget()));
  editor.raw = tomlProject !== null;
  const platform = currentPlatform();
  const sections = $derived(
    settingsSections.filter((s) => (!s.platform || s.platform === platform) && sectionShown(s.id)),
  );
  const navGroups = $derived(
    SECTION_GROUPS.map((g) => ({
      label: g.label && t(g.label),
      sections: g.ids.flatMap((id) => sections.filter((s) => s.id === id)),
    })).filter((g) => g.sections.length > 0),
  );

  let sectionId = $state<string>('general');
  let query = $state('');
  /** settings.open { key } (⌘K #478, a feature's link #477): opened once the search index is built. */
  let pendingKey = $state<string | null>(null);
  let Active = $state<Component<SettingsSectionProps> | null>(null);
  let sectionLoading = $state(false);
  let layerIssues = $state<ValidationIssue[]>([]);
  const layerErrors = $derived(layerIssues.filter((i) => i.severity === 'error'));
  const layerWarnings = $derived(layerIssues.filter((i) => i.severity === 'warning'));

  const configurable = $derived(projects.list.filter((p) => !p.builtin));

  $effect(() => {
    // section from the pane content (e.g. "Open Accounts settings"), also when settings.open
    // retargets this open pane, with its TOML request
    const wanted = content.section as SettingsSectionId | null;
    // untracked: a settings reload must not snap the pane back to the requested section
    if (wanted && untrack(() => sections.some((s) => s.id === wanted))) {
      // a section drawn on another's page (Accounts on Integrations): that page, scrolled to it
      const page = pageOf(wanted);
      sectionId = page;
      if (page !== wanted) void tick().then(() => reveal(`[data-subsection="${CSS.escape(wanted)}"] > h2`));
    }
    const key = takeKeyRequest();
    if (key) pendingKey = key;
    if (takeChangedRequest()) {
      query = t(CHANGED);
      active = 0;
      editor.raw = false;
    }
    const toml = takeTomlRequest();
    if (toml !== null) {
      editor.raw = true;
      untrack(
        () =>
          void editor.target(
            toml === true
              ? { layer: 'global', repoId: null }
              : { layer: 'project', projectId: toml, repoId: null },
          ),
      );
    }
  });

  // A section shown is a place ⌘K lists under Recent.
  $effect(() => noteRecent({ id: `setting:${sectionId}`, label: sectionId }));

  $effect(() => {
    // initial load only: layer / project / repo changes reload through editor.target()
    untrack(() => {
      void editor.load();
      void health.refresh(); // the Health nav count
    });
  });
  const problemCount = $derived(health.problems.length);

  const section = $derived<SettingsSection | undefined>(sections.find((s) => s.id === sectionId));

  $effect(() => {
    const s = section;
    if (!s) return;
    sectionLoading = true;
    void s.load().then((m) => {
      if (section?.id === s.id) {
        Active = m.default as unknown as Component<SettingsSectionProps>;
        sectionLoading = false;
      }
    });
  });

  // Parse / validation problems of the file being edited (last good config stays active).
  $effect(() => {
    const text = editor.doc?.text;
    if (!text) {
      layerIssues = [];
      return;
    }
    void ipc
      .settingsValidate({ layer: editor.layer, text })
      .then((i) => (layerIssues = i))
      .catch(() => (layerIssues = []));
  });

  // ---- search (#469) ------------------------------------------------------------------------------
  const SHOWN = 12;
  let listEl = $state<HTMLElement>();
  let mainEl = $state<HTMLElement>();
  let active = $state(0);
  let allFor = $state<string | null>(null); // the query "Show all" was pressed for
  const bindings = $derived.by(() => {
    const v = editor.valueOf('keys.bindings');
    return effectiveBindings(isRecord(v) ? (v as Record<string, string[]>) : {}, platform);
  });
  const index = $derived(editor.schema ? buildSearchIndex(editor.schema, sections, bindings) : []);
  $effect(() => {
    // A cold open has no schema yet: the row opens once it is loaded (#477).
    const key = pendingKey;
    if (!key || index.length === 0) return;
    pendingKey = null;
    const entry = index.find((e) => e.kind === 'key' && e.path === key);
    untrack(() => {
      // a key this repository file does not show would wait forever for its row: the search says so (#482)
      if (entry && (editor.layer !== 'repo' || repoRelevant(key))) open(entry);
      else {
        query = key; // a key the forms do not show: the search says so
        active = 0;
      }
    });
  });
  /** Typing "changed" first lists Changed by you; the rest of the query narrows it (DIRECTION §8, #586). */
  const CHANGED = msg('changed');
  const changedQuery = $derived.by(() => {
    const [word = '', ...rest] = query.trim().split(/\s+/);
    return [CHANGED, t(CHANGED)].some((w) => w.toLowerCase() === word.toLowerCase()) ? rest.join(' ') : null;
  });
  const changedOn = $derived(changedQuery !== null && !editor.raw);
  const searching = $derived(query.trim() !== '' && !editor.raw && !changedOn);
  const hits = $derived(
    searching
      ? searchSettings(index, query).filter(
          (h) => h.kind !== 'key' || editor.layer !== 'repo' || repoRelevant(h.path!),
        )
      : [],
  );
  const shown = $derived(allFor === query ? hits : hits.slice(0, SHOWN));
  // ---- Changed by you (#474) ----------------------------------------------------------------------
  $effect(() => {
    void settingsStore.lastChange; // any write (form, TOML, ⌘K, another window) re-reads the files
    const list = configurable;
    void readLayerFiles(list).then((f) => {
      editor.files = f;
    });
  });
  const changedRows = $derived(changedSettings(index, editor.files));
  /** Changed settings per file, for the Applies to picker and the banner (#475). */
  const perFile = $derived(
    changedRows.reduce<Record<string, number>>(
      (m, r) => ((m[fileKey(r.file)] = (m[fileKey(r.file)] ?? 0) + 1), m),
      {},
    ),
  );
  const changedHits = $derived(changedQuery ? searchSettings(changedRows, changedQuery) : changedRows);
  const counts = $derived(
    (changedOn ? changedHits : hits).reduce<Record<string, number>>(
      (m, h) => ((m[pageOf(h.section)] = (m[pageOf(h.section)] ?? 0) + 1), m),
      {},
    ),
  );
  $effect(() => {
    void active;
    listEl?.querySelector('.result.active')?.scrollIntoView?.({ block: 'nearest' });
  });

  let stopReveal: (() => void) | null = null;
  /** Scrolls to `selector` in the section once it is drawn (the section loads, then its data); event-driven, no timer. */
  function reveal(selector: string, then?: (el: HTMLElement) => void): void {
    stopReveal?.();
    const found = (): boolean => {
      const el = mainEl?.querySelector<HTMLElement>(selector);
      if (!el) return false;
      el.closest('details')?.setAttribute('open', ''); // an Advanced key
      el.scrollIntoView?.({ block: 'center' });
      el.removeAttribute('data-revealed');
      void el.offsetWidth; // restarts the highlight on a row revealed before
      el.setAttribute('data-revealed', '');
      then?.(el);
      return true;
    };
    if (!mainEl || found()) return;
    const obs = new MutationObserver(() => {
      if (found()) stopReveal?.();
    });
    obs.observe(mainEl, { childList: true, subtree: true });
    stopReveal = () => {
      obs.disconnect();
      stopReveal = null;
    };
  }

  function open(h: SearchEntry): void {
    query = '';
    sectionId = pageOf(h.section);
    editor.raw = !!h.toml; // TOML-only keys open Edit TOML
    if (h.toml) return;
    const sel =
      h.kind === 'key' && h.anchor
        ? `[data-testid="${h.anchor}"]` // a key drawn as a widget (the theme picker)
        : h.kind === 'key'
          ? `[data-path="${CSS.escape(h.path!)}"]`
          : h.kind === 'action'
            ? `[data-action="${CSS.escape(h.path!)}"]`
            : h.anchor
              ? `[data-testid="${h.anchor}"]`
              : h.kind === 'section' && pageOf(h.section) !== h.section
                ? `[data-subsection="${CSS.escape(h.section)}"] > h2`
                : null;
    const record =
      h.kind === 'action'
        ? (el: HTMLElement) => el.querySelector<HTMLElement>('[data-testid="record"]')?.click()
        : undefined;
    // after tick: the results (which hold the same data-path) are gone
    if (sel) void tick().then(() => reveal(sel, record));
  }

  /** A Changed by you row: the form on that row's file, then the row (#474). */
  function openChanged(r: ChangedRow): void {
    void editor.target(r.file);
    open(r);
  }

  // An override chip or "Change in All projects" (#475): that file's form, then the row, highlighted.
  editor.show = (target, path) => {
    void editor.target(target);
    const entry = index.find((e) => e.kind === 'key' && e.path === path);
    if (entry) open(entry);
  };

  /** Removes the row's key from its file through the form's write path (as #478's toggleSetting). */
  async function resetChanged(r: ChangedRow): Promise<void> {
    const ed = new SettingsEditor(r.file);
    await ed.refreshDoc(); // a repo file's trust
    for (const p of r.resets)
      if (!(await ed.reset(p)))
        toasts.error(ed.errors[p] ?? '', t('Could not reset {name}', { name: r.label }));
    await editor.refreshDoc();
    editor.files = await readLayerFiles(configurable);
  }

  /** ↵ on a hit: a simple value focuses its control, anything else opens. */
  function activate(h: SearchHit): void {
    if (!isInline(h)) return open(h);
    const row = listEl?.querySelector(`[data-hit="${CSS.escape(h.id)}"]`);
    (
      row?.querySelector<HTMLElement>('input, select, textarea') ?? row?.querySelector<HTMLElement>('button')
    )?.focus();
  }

  function onSearchKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' && query)
      query = ''; // empty: GlobalHost closes Settings (data-esc-close)
    else if (e.key === 'ArrowDown')
      active = Math.min(active + 1, (changedOn ? changedHits : shown).length - 1);
    else if (e.key === 'ArrowUp') active = Math.max(active - 1, 0);
    else if (e.key === 'Enter' && changedOn) {
      if (changedHits[active]) openChanged(changedHits[active]);
    } else if (e.key === 'Enter' && shown[active]) activate(shown[active]);
    else return;
    e.preventDefault();
  }
</script>

<div class="pane" data-testid="settings-pane" data-pane-kind="settings">
  {#if editor.layer !== 'global'}
    <p class="layer-help" data-testid="layer-help">
      {tn(
        'Changes here apply to {where} only. {n} setting set here.',
        'Changes here apply to {where} only. {n} settings set here.',
        perFile[fileKey(editor)] ?? 0,
        {
          // before readLayerFiles resolves (or when that file failed to read): the project's name (#482)
          where:
            editor.files.find((f) => fileKey(f) === fileKey(editor))?.where ??
            [
              projects.list.find((p) => p.id === editor.projectId)?.name,
              editor.layer === 'repo' ? editor.repoId : null,
            ]
              .filter(Boolean)
              .join(' › '),
        },
      )}
      <Button
        size="sm"
        variant="ghost"
        data-testid="layer-back"
        onclick={() => void editor.target({ layer: 'global', repoId: null })}
        >{t('Back to All projects')}</Button
      >
    </p>
  {/if}

  {#if settingsStore.pendingRestart.length > 0}
    <div class="banner warn" role="status" data-testid="restart-banner">
      <Icon name="refresh-cw" size={14} />
      {t('Restart Kelta to apply: {keys}', { keys: settingsStore.pendingRestart.join(', ') })}
    </div>
  {/if}

  {#if layerErrors.length > 0}
    <div class="banner err" role="alert" data-testid="layer-issues">
      <Icon name="circle-alert" size={14} />
      <div>
        <strong
          >{t('{file} has errors; the last good configuration is still active.', {
            file: editor.doc?.path.split('/').pop() ?? 'config',
          })}</strong
        >
        {@render issueList(layerErrors)}
      </div>
    </div>
  {/if}
  {#if layerWarnings.length > 0}
    <div class="banner warn" role="status" data-testid="layer-warnings">
      <Icon name="triangle-alert" size={14} />
      <div>
        <strong
          >{t('Warnings: these settings in {file} are ignored; the rest applies.', {
            file: editor.doc?.path.split('/').pop() ?? 'config',
          })}</strong
        >
        {@render issueList(layerWarnings)}
      </div>
    </div>
  {/if}
  {#snippet issueList(list: ValidationIssue[])}
    <ul>
      {#each list as i, n (n)}
        <li>
          {#if i.line}<code>{i.line}:{i.col ?? 1}</code>{/if}
          {#if i.path}<code>{i.path}</code>{/if}
          {i.message}
        </li>
      {/each}
    </ul>
  {/snippet}

  {#if editor.layer === 'repo'}<RepoTrust {editor} />{/if}

  <div class="body">
    <div class="side">
      <label class="search">
        <Icon name="search" size={14} />
        <!-- svelte-ignore a11y_autofocus -->
        <input
          type="search"
          placeholder={t('Search settings')}
          aria-label={t('Search settings')}
          bind:value={query}
          autofocus
          data-esc-close
          oninput={() => (active = 0)}
          onkeydown={onSearchKey}
        />
      </label>
      <nav aria-label={t('Settings sections')}>
        {#each navGroups as g (g.sections[0]!.id)}
          {#if g.label}<h2 class="nav-group">{g.label}</h2>{/if}
          {#each g.sections as s (s.id)}
            <button
              type="button"
              class:dim={(searching || changedOn) && !counts[s.id]}
              class:active={sectionId === s.id && !query}
              aria-current={sectionId === s.id && !query ? 'page' : undefined}
              data-section={s.id}
              onclick={() => {
                stopReveal?.();
                sectionId = s.id;
                query = '';
                editor.raw = false;
              }}
            >
              <Icon name={s.icon} size={14} />
              {sectionLabel(s)}
              {#if searching || changedOn}
                {#if counts[s.id]}<span class="count k-num" data-testid="nav-hits">{counts[s.id]}</span>{/if}
              {:else if s.id === 'advanced' && problemCount > 0}
                <span class="count" data-testid="health-count"
                  ><Badge tone="danger">{problemCount}</Badge></span
                >
              {/if}
            </button>
          {/each}
        {/each}
      </nav>
      <button
        type="button"
        class="k-link edit-file"
        data-testid="edit-toml-toggle"
        onclick={() => (editor.raw = !editor.raw)}
        >{editor.raw ? t('Back to form') : t('Edit settings file')}</button
      >
    </div>
    <main bind:this={mainEl}>
      {#if editor.raw}
        <EditToml {editor} />
      {:else if changedOn}
        <section data-testid="changed-settings">
          <h1>{t('Changed by you')}</h1>
          <p class="help">{t('Everything that differs from Kelta’s defaults, and where it is set.')}</p>
          {#if changedHits.length === 0}
            <EmptyState
              icon="search"
              title={changedQuery
                ? t('No matching setting')
                : t('Nothing changed: every setting is at its default.')}
            />
          {:else}
            <ol class="results" bind:this={listEl}>
              {#each changedHits as r, i (r.id)}
                <li class="result" class:active={i === active} data-hit={r.id}>
                  <span class="crumb"
                    >{r.crumb}{#if r.path}&ensp;<code>{r.path}</code>{/if}</span
                  >
                  <div class="line">
                    <span class="label">{r.label}</span>
                    {#if isInline(r) && r.field !== 'secret'}<code>{String(r.value)}</code>{/if}
                    {#each r.chords ?? [] as c (c)}<Kbd chord={c} />{/each}
                    <Badge tone="accent">{r.file.where}</Badge>
                    <Button size="sm" variant="ghost" onclick={() => openChanged(r)}
                      >{r.toml ? t('Edit TOML') : t('Open')}</Button
                    >
                    {#if resettable(r)}
                      <IconButton
                        icon="rotate-ccw-clock"
                        size="sm"
                        label={t('Reset {name} in {file}', { name: r.label, file: r.file.where })}
                        data-testid="changed-reset"
                        onclick={() => resetChanged(r)}
                      />
                    {/if}
                  </div>
                </li>
              {/each}
            </ol>
          {/if}
        </section>
      {:else if searching}
        <section data-testid="search-results">
          <h1>{t('Results for “{query}”', { query: query.trim() })}</h1>
          {#if !editor.ready}
            <Spinner size={16} />
          {:else if hits.length === 0}
            <EmptyState title={t('No matching setting')} icon="search">
              {#snippet actions()}
                <Button size="sm" onclick={() => dispatch('palette.open')}
                  >{t('Search actions in {keys}', {
                    keys: platform === 'macos' ? '⌘K' : macKeymap(platform) ? 'Super+K' : 'Ctrl+Shift+K',
                  })}</Button
                >
                <Button
                  size="sm"
                  variant="ghost"
                  icon="file-code"
                  onclick={() => {
                    query = '';
                    editor.raw = true;
                  }}>{t('Open the TOML file')}</Button
                >
              {/snippet}
            </EmptyState>
          {:else}
            <ol class="results" bind:this={listEl}>
              {#each shown as h, i (h.id)}
                <li class="result" class:active={i === active} data-hit={h.id}>
                  <span class="crumb"
                    >{h.crumb}{#if h.path}&ensp;<code>{h.path}</code>{/if}{#if h.why}<span class="why"
                        >{h.why}</span
                      >{/if}</span
                  >
                  {#if isInline(h)}
                    <Field path={h.path!} node={h.node!} depth={1} />
                  {:else}
                    <div class="line">
                      <span class="label">{h.label}</span>
                      {#each h.chords ?? [] as c (c)}<Kbd chord={c} />{/each}
                      <Button size="sm" variant="ghost" onclick={() => open(h)}
                        >{h.kind === 'action' ? t('Record') : h.toml ? t('Edit TOML') : t('Open')}</Button
                      >
                    </div>
                    {#if h.kind === 'section' && h.help}<p class="help">{h.help}</p>{/if}
                  {/if}
                </li>
              {/each}
            </ol>
            {#if shown.length < hits.length}
              <Button size="sm" variant="ghost" onclick={() => (allFor = query)}
                >{t('Show all {n} results', { n: hits.length })}</Button
              >
            {/if}
          {/if}
        </section>
      {:else}
        <h1>{section ? sectionLabel(section) : ''}</h1>
        {#if sectionLoading && !Active}
          <Spinner size={16} />
        {:else if Active}
          {@const Section = Active}
          <Section layer={editor.layer} projectId={editor.projectId} repoId={editor.repoId} />
        {/if}
      {/if}
    </main>
  </div>
</div>

<style>
  /* The row ⌘K or a search result opened: a short accent wash. */
  main :global([data-revealed]) {
    animation: k-revealed 1.6s var(--k-ease);
  }

  .layer-help {
    margin: 0;
    padding: var(--k-space-2) var(--k-space-4);
    font-size: var(--k-font-size-sm);
    color: var(--k-fg-muted);
    background: var(--k-bezel-raised);
    display: flex;
    align-items: center;
    gap: var(--k-space-3);
  }

  .pane {
    container: settings / inline-size;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--k-well);
  }

  .side {
    display: flex;
    flex-direction: column;
    width: 190px;
    flex: none;
    min-height: 0;
    border-right: 1px solid var(--k-border);
  }

  .edit-file {
    align-self: flex-start;
    margin: var(--k-space-2) var(--k-space-4) var(--k-space-3);
    font-size: var(--k-font-size-sm);
  }

  .search {
    display: inline-flex;
    align-items: center;
    gap: var(--k-space-2);
    margin: var(--k-space-3) var(--k-space-3) 0;
    padding: 0 var(--k-space-3);
    height: var(--k-control-height-sm);
    border: 1px solid var(--k-border);
    border-radius: var(--k-radius);
    background: var(--k-well);
    color: var(--k-fg-subtle);
  }

  .search input {
    border: none;
    background: transparent;
    color: var(--k-fg);
    outline: none;
    width: 100%;
    min-width: 0;
  }

  .banner {
    display: flex;
    align-items: flex-start;
    gap: var(--k-space-3);
    padding: var(--k-space-3) var(--k-space-5);
  }

  .banner ul {
    margin: var(--k-space-2) 0 0;
    padding-left: var(--k-space-5);
  }

  .warn {
    background: color-mix(in srgb, var(--k-warn) 12%, transparent);
  }

  .err {
    background: color-mix(in srgb, var(--k-danger) 10%, transparent);
    color: var(--k-fg);
  }

  .body {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  nav {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-1);
    flex: 1;
    min-height: 0;
    padding: var(--k-space-2) 0 var(--k-space-5);
    overflow-y: auto;
  }

  /* Rows keep their height and the list scrolls: shrinking them cut sections off (#362). */
  nav > * {
    flex: none;
  }

  /* Same grammar as list group headers (DESIGN §6.8): 13/600 muted, sentence case. */
  .nav-group {
    margin: var(--k-space-4) 0 var(--k-space-1);
    padding: 0 var(--k-space-4);
    font-size: var(--k-font-size-sm);
    font-weight: var(--k-weight-strong);
    color: var(--k-fg-subtle);
  }

  .nav-group:first-child {
    margin-top: var(--k-space-2);
  }

  nav button {
    display: flex;
    align-items: center;
    gap: var(--k-space-3);
    min-height: var(--k-row-height);
    padding: var(--k-space-1) var(--k-space-4);
    border: none;
    background: transparent;
    color: var(--k-fg-muted);
    text-align: left;
    cursor: pointer;
  }

  nav .count {
    margin-left: auto;
  }

  nav button.dim {
    opacity: 0.5;
  }

  nav button:hover {
    background: var(--k-bg-hover);
  }

  nav button.active {
    background: var(--k-bg-selected);
    box-shadow: inset 2px 0 0 var(--k-accent);
    color: var(--k-fg);
  }

  main {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding: var(--k-space-5) var(--k-space-6);
  }

  main > :global(*) {
    max-width: 880px;
  }

  h1 {
    margin: 0 0 var(--k-space-2);
    font-size: var(--k-font-size-lg);
    font-weight: var(--k-weight-strong);
  }

  /* Narrow pane: a slimmer nav, so the rows keep their two columns longer. */
  @container settings (max-width: 760px) {
    .side {
      width: 150px;
    }

    nav button {
      padding: var(--k-space-1) var(--k-space-3);
    }

    .nav-group {
      padding: 0 var(--k-space-3);
    }

    main {
      padding: var(--k-space-4);
    }
  }

  .results {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .result {
    border-bottom: 1px solid var(--k-border);
  }

  .result.active {
    box-shadow: inset 2px 0 0 var(--k-accent);
  }

  .line {
    display: flex;
    align-items: center;
    gap: var(--k-space-3);
    min-height: var(--k-row-height);
  }

  .line .label {
    flex: 1;
  }

  .why {
    margin-left: var(--k-space-2);
    color: var(--k-fg-muted);
    font-style: italic;
  }

  .help {
    margin: 0 0 var(--k-space-2);
    color: var(--k-fg-muted);
    font-size: var(--k-font-size-sm);
  }

  .crumb {
    display: block;
    margin-top: var(--k-space-3);
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-subtle);
  }
</style>

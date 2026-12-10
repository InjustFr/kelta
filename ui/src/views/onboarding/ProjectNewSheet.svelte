<script lang="ts">
  // "New project" (SPEC §2): pick a folder, `project_detect` infers repos, remotes and tracker
  // hints, the user edits the draft and `project_create` writes projects/<id>.toml.
  import { t } from '$lib/i18n/index.svelte';
  import type { SheetProps } from '$app/registry';
  import type { ProjectDraft } from '$lib/gen';
  import * as ipc from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { projects, settings, toasts } from '$lib/stores';
  import Badge from '$lib/ui/Badge.svelte';
  import Button from '$lib/ui/Button.svelte';
  import IconButton from '$lib/ui/IconButton.svelte';
  import Select from '$lib/ui/Select.svelte';
  import Sheet from '$lib/ui/Sheet.svelte';
  import TextInput from '$lib/ui/TextInput.svelte';

  import BrowseButton from '../../shell/BrowseButton.svelte';

  import LinePicker from './LinePicker.svelte';
  import { bindTracker, hasIssues, newRepo, removeRepo, setPrimary, slugify, validateDraft } from './draft';

  let { onclose, path: initialPath }: SheetProps = $props();

  let path = $state('');
  $effect.pre(() => {
    if (typeof initialPath === 'string' && path === '') path = initialPath;
  });
  let draft = $state<ProjectDraft | null>(null);
  let scanned = '';
  let detecting = $state(false);
  let creating = $state(false);
  let error = $state<string | null>(null);
  let idTouched = $state(false);

  const accounts = $derived(Object.entries(settings.value()?.accounts ?? {}));
  const accountOptions = $derived([
    { value: '', label: t('No tracker') },
    ...accounts.map(([id, a]) => ({ value: id, label: `${id} (${a.kind})` })),
  ]);
  const issues = $derived(
    draft
      ? validateDraft(
          draft,
          projects.list.map((p) => p.id),
        )
      : null,
  );

  $effect(() => {
    if (settings.value() === null) void settings.load().catch(() => undefined);
  });

  async function detect(): Promise<void> {
    if (!path.trim()) return;
    detecting = true;
    error = null;
    try {
      draft = await ipc.projectDetect({ path: path.trim() });
      scanned = path.trim();
      idTouched = false;
    } catch (err) {
      draft = null;
      error = toIpcError('project_detect', err).message;
    } finally {
      detecting = false;
    }
  }

  function onName(): void {
    if (draft && !idTouched) draft.suggested_id = slugify(draft.name);
  }

  function pickTracker(account: string): void {
    if (!draft) return;
    if (!account) {
      draft.tracker = null;
      return;
    }
    const kind = settings.value()?.accounts[account]?.kind ?? 'github';
    const hint = draft.tracker_hints.find((h) => h.account === account || h.kind === kind)?.key ?? null;
    draft.tracker = bindTracker(account, kind, hint);
  }

  async function create(): Promise<void> {
    if (!draft || !issues || hasIssues(issues)) return;
    creating = true;
    error = null;
    try {
      const info = await ipc.projectCreate({ draft: $state.snapshot(draft) as ProjectDraft });
      await projects.activate(info.id).catch(() => undefined);
      toasts.info(t('Project {name} created', { name: info.name }));
      onclose();
    } catch (err) {
      error = toIpcError('project_create', err).message;
    } finally {
      creating = false;
    }
  }
</script>

<Sheet title={t('New project')} {onclose} width={620}>
  <form
    id="project-new-form"
    class="sheet"
    onsubmit={(e) => {
      e.preventDefault();
      if (draft && path.trim() === scanned) void create();
      else void detect();
    }}
  >
    <div class="pick">
      <TextInput
        label={t('Folder')}
        bind:value={path}
        placeholder={t('Path to a code folder, e.g. ~/code/shop')}
        data-testid="project-path"
      />
      <BrowseButton value={path} onpick={(p) => (path = p)} />
      {#if draft}<Button icon="search" loading={detecting} disabled={!path.trim()} onclick={detect}
          >{t('Scan again')}</Button
        >{/if}
    </div>
    <p class="hint">
      {t(
        'A git repository, or a folder containing several. Kelta lists the repositories and tracker it finds; you confirm before anything is saved.',
      )}
    </p>

    {#if error}<p class="error" role="alert" data-testid="project-error">{error}</p>{/if}

    {#if draft && issues}
      <TextInput label={t('Name')} bind:value={draft.name} oninput={onName} error={issues.name} />
      <TextInput
        label={t('Id')}
        bind:value={draft.suggested_id}
        oninput={() => (idTouched = true)}
        error={issues.id}
        hint={t('Becomes projects/<id>.toml.')}
      />

      <LinePicker value={draft.color} onchange={(c) => draft && (draft.color = c)} />
      <TextInput
        label={t('Initial (optional)')}
        hint={t('One or two letters shown in the sidebar. Leave empty to use the first letter of the name.')}
        maxlength={2}
        value={draft.icon ?? ''}
        oninput={(e) => draft && (draft.icon = e.currentTarget.value || null)}
      />

      <fieldset>
        <legend>{t('Repositories')}</legend>
        {#if issues.repos}<p class="error">{issues.repos}</p>{/if}
        {#each draft.repos as repo, i (i)}
          <div class="repo" data-testid="repo-row">
            <div class="repo-head">
              <label class="radio">
                <input
                  type="radio"
                  name="primary"
                  checked={repo.primary}
                  onchange={() => draft && (draft.repos = setPrimary(draft.repos, i))}
                />
                {t('Primary')}
              </label>
              {#if repo.code_host}<Badge tone="info">{repo.code_host.repo}</Badge>{/if}
              <span class="spacer"></span>
              <IconButton
                icon="trash"
                label={t('Remove repository')}
                onclick={() => draft && (draft.repos = removeRepo(draft.repos, i))}
              />
            </div>
            <div class="grid">
              <TextInput label={t('Id')} bind:value={repo.id} error={issues.repo[i]} />
              <TextInput label={t('Path')} bind:value={repo.path} />
              <TextInput label={t('Remote')} bind:value={repo.remote} />
              <TextInput label={t('Base branch')} bind:value={repo.base} />
            </div>
            {#if draft.code_host_hints.find((h) => h.repo_id === repo.id)}
              {@const hint = draft.code_host_hints.find((h) => h.repo_id === repo.id)!}
              <p class="hint">
                {hint.kind}&ensp;<code>{hint.host}/{hint.repo}</code>&ensp;{#if hint.account}{t(
                    'account {id}',
                    {
                      id: hint.account,
                    },
                  )}{:else}{t('no matching account yet')}{/if}
              </p>
            {/if}
          </div>
        {/each}
        <Button
          size="sm"
          icon="plus"
          onclick={() => draft && (draft.repos = [...draft.repos, newRepo(draft.repos.length, false)])}
          >{t('Add repository')}</Button
        >
      </fieldset>

      <fieldset>
        <legend>{t('Tracker')}</legend>
        {#each draft.tracker_hints as h (h.kind + (h.key ?? ''))}
          <p class="hint">
            {t('Detected: {what}', { what: `${h.kind}${h.key ? ` ${h.key}` : ''}` })} — {h.reason}
          </p>
        {/each}
        <Select
          label={t('Tracker account')}
          value={draft.tracker?.account ?? ''}
          options={accountOptions}
          onchange={pickTracker}
        />
        {#if accounts.length === 0}
          <p class="hint">{t('No accounts yet. Add one in Settings → Accounts, then bind it here later.')}</p>
        {/if}
      </fieldset>
    {/if}
  </form>

  {#snippet actions()}
    <Button variant="ghost" onclick={onclose}>{t('Cancel')}</Button>
    <!-- One primary throughout: scan the folder first, then create from what was found. -->
    {#if draft}
      <Button
        variant="primary"
        loading={creating}
        disabled={!issues || hasIssues(issues)}
        type="submit"
        form="project-new-form"
        chord="mod+enter"
        data-testid="project-create">{t('Create project')}</Button
      >
    {:else}
      <Button
        variant="primary"
        icon="search"
        loading={detecting}
        disabled={!path.trim()}
        type="submit"
        form="project-new-form"
        data-testid="project-create">{t('Scan folder')}</Button
      >
    {/if}
  {/snippet}
</Sheet>

<style>
  .sheet {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-4);
  }

  .pick {
    display: flex;
    align-items: flex-end;
    gap: var(--k-space-3);
  }

  .pick :global(.k-field) {
    flex: 1;
  }

  .pick + .hint {
    margin-top: calc(-1 * var(--k-space-3));
  }

  fieldset {
    border: 1px solid var(--k-border);
    border-radius: var(--k-radius);
    padding: var(--k-space-3) var(--k-space-4);
    display: flex;
    flex-direction: column;
    gap: var(--k-space-3);
  }

  legend {
    padding: 0 var(--k-space-2);
    color: var(--k-fg-muted);
  }

  .repo {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-2);
    padding-bottom: var(--k-space-3);
    border-bottom: 1px solid var(--k-border);
  }

  .repo-head {
    display: flex;
    align-items: center;
    gap: var(--k-space-3);
  }

  .radio {
    display: inline-flex;
    gap: var(--k-space-2);
    align-items: center;
  }

  .spacer {
    flex: 1;
  }

  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--k-space-3);
  }

  .hint {
    margin: 0;
    color: var(--k-fg-muted);
    font-size: var(--k-font-size-sm);
  }

  .error {
    margin: 0;
    color: var(--k-danger);
  }
</style>

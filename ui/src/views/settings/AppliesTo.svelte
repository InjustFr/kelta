<script lang="ts">
  // Settings › Projects (#475, #586): which file the form edits for one project, the project or one of its repositories.
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectInfo } from '$lib/gen';
  import Button from '$lib/ui/Button.svelte';
  import Menu, { type MenuItem } from '$lib/ui/Menu.svelte';

  import { fileKey, type EditorTarget, type SettingsEditor } from './lib/editor.svelte';

  interface Props {
    editor: SettingsEditor;
    project: ProjectInfo;
  }
  let { editor, project }: Props = $props();

  let menu = $state<{ x: number; y: number } | null>(null);
  const choices = $derived.by(() => {
    const all: { target: EditorTarget; label: string }[] = [
      { target: { layer: 'project', projectId: project.id, repoId: null }, label: project.name },
      ...project.repos.map((r) => ({
        target: { layer: 'repo' as const, projectId: project.id, repoId: r.id },
        label: `${project.name} › ${r.id}`,
      })),
    ];
    return all.map((c) => ({ ...c, id: fileKey(c.target) }));
  });
  const current = $derived(fileKey(editor));
  const items = $derived(
    choices.map(({ id, target, label }, i): MenuItem => {
      const file = editor.files.find((f) => fileKey(f) === id);
      return {
        id,
        label,
        icon: id === current ? 'check' : undefined,
        title: file?.path,
        detail: target.layer === 'repo' && file?.trusted === false ? t('needs trust') : undefined,
        group:
          i === 1
            ? t(
                'One repository: its .kelta/config.toml sets tools, triggers, commands, env, worktree and prompt settings only',
              )
            : undefined,
      };
    }),
  );

  function pick(id: string): void {
    const c = choices.find((x) => x.id === id);
    if (c) void editor.target(c.target);
  }
</script>

<Button
  size="sm"
  variant="ghost"
  icon="chevron-down"
  aria-haspopup="menu"
  aria-expanded={!!menu}
  data-testid="applies-to"
  onclick={(e) => {
    const r = e.currentTarget.getBoundingClientRect();
    menu = { x: r.left, y: r.bottom + 4 };
  }}>{choices.find((c) => c.id === current)?.label ?? t('Override settings')}</Button
>
{#if menu}
  <Menu {items} x={menu.x} y={menu.y} label={t('Applies to')} onselect={pick} onclose={() => (menu = null)} />
{/if}

import { t } from '$lib/i18n/index.svelte';
import { registerAction } from '$lib/actions';
import type { JsonValue } from '$lib/gen';
import * as ipc from '$lib/ipc/commands';
import { toasts, sessions, ui } from '$lib/stores';

import { activateProject } from '../../shell/nav';

import { SettingsEditor } from './lib/editor.svelte';

let tomlRequest: string | true | null = null;

let sourceRequest: { id: string } | null = null;

let keyRequest: string | null = null;

export function takeKeyRequest(): string | null {
  const key = keyRequest;
  keyRequest = null;
  return key;
}

let changedRequest = false;

export function takeChangedRequest(): boolean {
  const c = changedRequest;
  changedRequest = false;
  return c;
}

const sourceListeners = new Set<() => void>();

export function onSourceRequest(fn: () => void): () => void {
  sourceListeners.add(fn);
  return () => void sourceListeners.delete(fn);
}

export function takeSourceRequest(): { id: string } | null {
  const req = sourceRequest;
  sourceRequest = null;
  return req;
}

export function takeTomlRequest(): string | true | null {
  const id = tomlRequest;
  tomlRequest = null;
  return id;
}

const MOVED: Record<string, string> = { window: 'general' };

registerAction('settings.open', (args) => {
  const asked = typeof args?.section === 'string' ? args.section : null;
  const section = asked === null ? null : (MOVED[asked] ?? asked);
  tomlRequest = typeof args?.toml === 'string' ? args.toml : args?.toml === true ? true : null;
  sourceRequest = typeof args?.source_id === 'string' ? { id: args.source_id } : null;
  keyRequest = typeof args?.key === 'string' ? args.key : null;
  changedRequest = args?.changed === true;
  const wasOpen = ui.settings !== null;
  if (
    wasOpen &&
    section === null &&
    tomlRequest === null &&
    sourceRequest === null &&
    keyRequest === null &&
    !changedRequest
  ) {
    ui.settings = null;
    return;
  }
  ui.settings = { section };
  if (wasOpen && sourceRequest !== null) sourceListeners.forEach((fn) => fn());
});

registerAction('claude.mcp_install', async () => {
  await ipc.claudeMcpInstall();
  toasts.info(t("Kelta's ticket tools are installed: new Claude sessions list them"));
});
registerAction('claude.mcp_never', async () => {
  await ipc.settingsSet({ layer: 'global', path: 'claude.mcp_offer', value: false });
});
registerAction('claude.hooks_install', async () => {
  await ipc.claudeHooksInstall();
  toasts.info(t('Installed: Claude sessions you start from now on show on Home'));
});
registerAction('claude.hooks_never', async () => {
  await ipc.settingsSet({ layer: 'global', path: 'claude.hooks_offer', value: false });
});

export async function toggleSetting(path: string, label: string): Promise<void> {
  const editor = new SettingsEditor();
  await editor.refreshDoc();
  if (!editor.doc) {
    toasts.error(editor.loadError ?? '', label);
    return;
  }
  const before = editor.layerValue(path) ?? null;
  const on = editor.valueOf(path) !== true;
  if (!(await editor.set(path, on))) {
    toasts.error(editor.errors[path] ?? '', label);
    return;
  }
  toasts.push({
    level: 'info',
    text: on ? t('{setting} turned on', { setting: label }) : t('{setting} turned off', { setting: label }),
    action: { label: t('Undo'), command: 'settings.restore', args: { path, value: before } },
  });
}

registerAction('settings.restore', async (args) => {
  const path = typeof args?.path === 'string' ? args.path : '';
  const editor = new SettingsEditor();
  if (!(await editor.set(path, (args?.value ?? null) as JsonValue)))
    toasts.error(editor.errors[path] ?? '', t('Undo'));
});

registerAction('claude.setup', async () => {
  try {
    const info = await ipc.claudeSetup();
    sessions.upsert(info);
    await activateProject(info.project_id);
  } catch (err) {
    toasts.error(err, t('Could not start the setup with Claude'));
  }
});

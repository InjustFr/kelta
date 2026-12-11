import { mount, unmount, type Component } from 'svelte';

import * as samples from '$lib/gen/fixtures';
import type { PluginInstallPreview, ScreenOpenResult } from '$lib/gen';
import { getTransport, setTransport } from '$lib/ipc/transport';

import preview from './hello-screen.preview.json';

const hello = preview as unknown as PluginInstallPreview;
export const opened: ScreenOpenResult[] = [];

export function useHelloScreen(): void {
  const base = getTransport();
  setTransport({
    ...base,
    async invoke<T>(
      cmd: string,
      args?: Record<string, unknown> | Uint8Array,
      opts?: { headers?: Record<string, string> },
    ) {
      const a = (args ?? {}) as Record<string, unknown>;
      if (cmd === 'plugin_inspect') return structuredClone(hello) as T;
      if (cmd === 'plugin_install') {
        const m = hello.manifest;
        const info = {
          ...structuredClone(samples.pluginInfo),
          id: m.id,
          name: m.name,
          version: m.version,
          description: m.description,
          permissions: m.permissions,
          granted: a.grant as string[],
          contributes: m.contributes,
        };
        const state = window.__keltaMock!.state;
        state.plugins = [...state.plugins.filter((p) => p.id !== m.id), info];
        return structuredClone(info) as T;
      }
      const result = await base.invoke<T>(cmd, args, opts);
      if (cmd === 'plugin_screen_open') opened.push(result as ScreenOpenResult);
      return result;
    },
  });
}

export async function mountView(
  load: () => Promise<{ default: unknown }>,
  props: Record<string, unknown>,
): Promise<() => void> {
  const { default: View } = await load();
  const target = document.createElement('div');
  target.style.cssText = 'position:fixed;inset:0;z-index:100;background:var(--k-bg)';
  document.body.appendChild(target);
  const app = mount(View as Component<Record<string, unknown>>, { target, props });
  return () => {
    void unmount(app);
    target.remove();
  };
}

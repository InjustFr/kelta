import './styles/tokens.css';
import './styles/base.css';

import { mount } from 'svelte';

import * as actions from '$lib/actions';
import { appClose, appReady } from '$lib/ipc/commands';
import { setDetached } from '$lib/layout';
import { createTauriTransport } from '$lib/ipc/tauri';
import { setTransport } from '$lib/ipc/transport';
import * as stores from '$lib/stores';
import { setLocale } from '$lib/i18n/index.svelte';
import { pasteDroppedPaths } from '$lib/terminal/drop';
import { injectSprite } from '$lib/ui/icons';

import * as registry from './app/registry';
import Shell from './shell/Shell.svelte';

import.meta.glob(['./shell/actions.ts', './views/*/actions.ts'], { eager: true });

async function start(): Promise<void> {
  if (import.meta.env.VITE_IPC === 'mock') {
    const { createMockTransport } = await import('$lib/ipc/mock');
    const { transport, controls } = createMockTransport({
      keepGlobalLayout: true,
      settings: window.__keltaMockSettings,
      appInfo: window.__keltaMockAppInfo,
    });
    setTransport(transport);
    window.__keltaMock = controls;
    window.__keltaMockInit?.(controls.state);
    window.__kelta = { stores, registry, actions };
  } else {
    setTransport(createTauriTransport());
    // The webview is destroyed on close: save the debounced layout first, then let Rust decide
    // (quit question or close). Without preventDefault Tauri destroys the window right after.
    // Closing a detached window (#342) brings its tab back to the main window.
    const shown = window.__KELTA_DETACHED__;
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
      getCurrentWindow().onCloseRequested(async (e) => {
        e.preventDefault();
        if (shown) stores.layout.update(shown.project_id, (l) => setDetached(l, shown.tab_id, false));
        await Promise.race([stores.toasts.flushUndo(), new Promise<void>((done) => setTimeout(done, 1000))]);
        await stores.layout.flushForClose();
        if (shown) await getCurrentWindow().destroy();
        else await appClose().catch(() => getCurrentWindow().destroy());
      }),
    );
    // Linux: Tauri's native handler delivers file drops (#524). macOS keeps it off (#480) and gets them below.
    void import('@tauri-apps/api/webview').then(({ getCurrentWebview }) =>
      getCurrentWebview().onDragDropEvent(({ payload: p }) => {
        // wry's GTK handler passes the widget's logical x,y through unscaled (typed as physical), so no / devicePixelRatio.
        if (p.type === 'drop') pasteDroppedPaths(p.paths, p.position.x, p.position.y);
      }),
    );
    window.addEventListener('kelta:file-drop', (e) => {
      const { paths, x, y } = (e as CustomEvent<{ paths: string[]; x: number; y: number }>).detail;
      pasteDroppedPaths(paths, x, y);
    });
  }
  window.addEventListener('beforeunload', () => {
    void stores.toasts.flushUndo();
    void stores.layout.flush();
  });

  // On macOS the webview still gets Finder files and dragged links (Tauri's handler is off, #480; file paths reach
  // terminals through kelta:file-drop, #549): one that no target takes would navigate the page away. In-app drags
  // carry only text/plain and stay untouched.
  const external = (e: DragEvent): void => {
    if (e.dataTransfer?.types.some((t) => t === 'Files' || t === 'text/uri-list')) e.preventDefault();
  };
  window.addEventListener('dragover', external);
  window.addEventListener('drop', external);

  injectSprite();
  await setLocale(null);
  const target = document.getElementById('app');
  if (!target) throw new Error('#app missing');
  mount(Shell, { target });
  void stores.bootstrap();

  if (!window.__KELTA_DETACHED__) {
    requestAnimationFrame(() => {
      appReady({ t_ms: performance.now() }).catch(() => {});
    });
  }
}

void start();

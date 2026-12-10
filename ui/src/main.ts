// Entry point: selects the IPC transport (VITE_IPC=mock → in-memory mock), mounts the shell and
// loads the startup data. Keep this file small: it is part of the initial bundle.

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

// Action handlers of every lane (BUILD_PLAN §2.4): ui/src/shell/actions.ts + ui/src/views/*/actions.ts.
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
    window.__keltaMockInit?.(controls.state); // e2e: edit the mock state before bootstrap (a fresh install, #587)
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
        else await appClose().catch(() => getCurrentWindow().destroy()); // never leave an unclosable window
      }),
    );
    // Linux: Tauri's native handler delivers file drops (#524). macOS keeps it off (#480) and gets them below.
    void import('@tauri-apps/api/webview').then(({ getCurrentWebview }) =>
      getCurrentWebview().onDragDropEvent(({ payload: p }) => {
        // wry's GTK handler passes the widget's logical x,y through unscaled (typed as physical), so no / devicePixelRatio.
        if (p.type === 'drop') pasteDroppedPaths(p.paths, p.position.x, p.position.y);
      }),
    );
    // macOS: the WryWebView drop hook (platform/webview.rs) sends a drop's Finder paths here, in CSS px (#549).
    window.addEventListener('kelta:file-drop', (e) => {
      const { paths, x, y } = (e as CustomEvent<{ paths: string[]; x: number; y: number }>).detail;
      pasteDroppedPaths(paths, x, y);
    });
  }
  // shortcut: best effort on reload, and on Cmd+Q when app.quit_sessions is keep/stop (Rust exits without the page), upgrade by routing that quit through the UI.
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
  await setLocale(null); // the OS language from the first frame; settings may override it once loaded
  const target = document.getElementById('app');
  if (!target) throw new Error('#app missing');
  mount(Shell, { target });
  void stores.bootstrap();

  // First frame after mount: clears the launch crash guard (ARCH §12.4) and marks cold start (the
  // main window's, not a detached one's).
  if (!window.__KELTA_DETACHED__) {
    requestAnimationFrame(() => {
      appReady({ t_ms: performance.now() }).catch(() => {});
    });
  }
}

void start();

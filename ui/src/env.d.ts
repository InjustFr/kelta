/// <reference types="svelte" />
/// <reference types="vite/client" />

declare module 'virtual:lucide-names' {
  const names: string[];
  export default names;
}

interface ImportMetaEnv {
  readonly VITE_IPC?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  __KELTA_DETACHED__?: import('./shell/detached').DetachedTab;
  __keltaMock?: import('$lib/ipc/mock').MockControls;
  __keltaMockSettings?: Record<string, import('$lib/gen').JsonValue>;
  __keltaMockAppInfo?: Partial<import('$lib/gen').AppInfo>;
  __keltaMockInit?: (state: import('$lib/ipc/mock').MockState) => void;
  __kelta?: {
    stores: typeof import('$lib/stores');
    registry: typeof import('./app/registry');
    actions: typeof import('$lib/actions');
  };
}

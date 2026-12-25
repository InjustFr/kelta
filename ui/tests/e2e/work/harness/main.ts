import '../../../../src/styles/tokens.css';
import '../../../../src/styles/base.css';

import { mount } from 'svelte';

import * as registry from '$app/registry';
import * as actions from '$lib/actions';
import { createMockTransport } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import * as stores from '$lib/stores';
import { injectSprite } from '$lib/ui/icons';
import { keepFocus } from '$lib/ui/modal';

import Harness from './Harness.svelte';

import.meta.glob(['../../../../src/shell/actions.ts', '../../../../src/views/*/actions.ts'], { eager: true });

const { transport, controls } = createMockTransport({ settings: window.__keltaMockSettings });
setTransport(transport);
window.__keltaMock = controls;
window.__kelta = { stores, registry, actions };

injectSprite();
keepFocus(document.body);
const target = document.getElementById('app');
if (!target) throw new Error('#app missing');
mount(Harness, { target });
void stores.bootstrap();

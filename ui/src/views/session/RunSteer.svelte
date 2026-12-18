<script lang="ts">
  import { tick } from 'svelte';

  import { answer } from '$lib/claudeAnswer';
  import type { TicketRef, WorkflowRecentRun, WorkflowRunDetail } from '$lib/gen';
  import { formatDate, msg, t, tn } from '$lib/i18n/index.svelte';
  import { clipboardWrite, trackerAppendBody } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { stateOf } from '$lib/state';
  import { toasts } from '$lib/stores';
  import { Button, Select, TextInput, Toggle } from '$lib/ui';

  import { runSession } from '../../shell/stop.svelte';
  import { openRow, type BaseRow } from '../home/rows';
  import { sessionWorkTitle } from '../work/live';
  import { findingsOf } from './run';
  import {
    type Control,
    controlsOf,
    defaultFrom,
    fixFeedback,
    instruction,
    NOTE_MAX,
    PENDING_MS,
    type PendingSteer,
    redirectFeedback,
    type Steer,
    stepsOf,
  } from './steer';
  import { beginSteer, endSteer, pendingOf, steerUi } from './steer.svelte';

  let { detail, run, row }: { detail: WorkflowRunDetail; run: WorkflowRecentRun; row: BaseRow } = $props();

  type Panel =
    { kind: 'copy'; control: Control; text: string; at: number; from: string | null } | { kind: 'redirect' };

  const LABEL: Record<Control, string> = {
    pause: msg('Pause'),
    continue: msg('Continue'),
    fix: msg('Fix with Claude'),
    redirect: msg('Redirect'),
  };

  const controls = $derived(controlsOf(run, detail));
  const steps = $derived(stepsOf(detail));
  const session = $derived(runSession(run));
  const waiting = $derived(!!session && stateOf(session) === 'needs');
  const name = $derived(session ? sessionWorkTitle(session) : '');
  const pend = $derived(pendingOf(run.run_id));
  const openFindings = $derived(findingsOf(detail.facts).filter((f) => !f.fact.resolved).length);

  let panel = $state<Panel | null>(null);
  let late = $state(false);
  let sending = $state(false);
  let opener: HTMLElement | null = null;
  let form = $state<HTMLFormElement>();
  let note = $state('');
  let from = $state('');
  let append = $state(true);
  let error = $state<string | null>(null);
  let appendedNote: string | null = null;

  const busy = $derived((!!pend && !late) || sending);
  const disabled = $derived(busy || waiting);
  const ticket = $derived<TicketRef | null>(run.ticket);
  const noteOk = $derived(note.trim().length > 0 && note.length <= NOTE_MAX);
  const restart = $derived(run.outcome === 'running');

  $effect(() => {
    late = false;
    if (!pend) return;
    const id = setTimeout(() => (late = true), Math.max(0, PENDING_MS - (Date.now() - pend.since)));
    return () => clearTimeout(id);
  });
  $effect(() => {
    if (pend?.control === 'pause' && run.status != null) endSteer(run.run_id);
  });
  $effect(() => {
    if (!panel) return;
    steerUi.close = close;
    return () => {
      if (steerUi.close === close) steerUi.close = null;
    };
  });

  function close(): void {
    panel = null;
    error = null;
    void tick().then(() => opener?.focus());
  }

  function begin(control: Control, at: number, stepFrom: string | null, copy: boolean): void {
    const p: PendingSteer = {
      run_id: run.run_id,
      session_uuid: run.session_uuid,
      workflow: run.workflow,
      ticket_key: run.ticket_key,
      control,
      at,
      since: Date.now(),
      from: stepFrom,
      copy,
    };
    beginSteer(p);
  }

  async function go(control: Control, steer?: Steer): Promise<boolean> {
    const at = steer?.at ?? Date.now();
    const text = instruction(control, run, detail, steer);
    if (session && !waiting) {
      sending = true;
      const sent = await answer(session.id, text).finally(() => (sending = false));
      if (!sent) return false;
      begin(control, at, steer?.from ?? null, false);
      panel = null;
      return true;
    }
    panel = { kind: 'copy', control, text, at, from: steer?.from ?? null };
    return true;
  }

  async function press(control: Control, e: MouseEvent): Promise<void> {
    opener = e.currentTarget as HTMLElement;
    if (control === 'redirect') {
      note = '';
      from = defaultFrom('redirect', detail);
      append = true;
      error = null;
      appendedNote = null;
      panel = { kind: 'redirect' };
      await tick();
      form?.querySelector('textarea')?.focus();
    } else if (control === 'fix') {
      await go('fix', { at: Date.now(), from: defaultFrom('fix', detail), feedback: fixFeedback(detail) });
    } else {
      await go(control);
    }
  }

  async function submit(): Promise<void> {
    if (!noteOk || busy) return;
    const text = note.trim();
    let appended = false;
    if (append && ticket) {
      appended = true;
      if (appendedNote !== text) {
        sending = true;
        const when = formatDate(Date.now(), { dateStyle: 'medium', timeStyle: 'short' });
        try {
          await trackerAppendBody({
            ticket,
            markdown: `## ${t('Redirected from Kelta')} ${when}\n\n${text}`,
          });
          appendedNote = text;
        } catch (err) {
          error = toIpcError('tracker_append_body', err).message;
          return;
        } finally {
          sending = false;
        }
      }
    }
    error = null;
    await go('redirect', { at: Date.now(), from, feedback: redirectFeedback(text, appended) });
  }

  async function copy(p: Extract<Panel, { kind: 'copy' }>): Promise<void> {
    try {
      await clipboardWrite({ kind: 'clipboard', text: p.text });
    } catch (err) {
      toasts.error(err, t('Copy'));
      return;
    }
    toasts.info(t('Copied'));
    begin(p.control, p.at, p.from, true);
    close();
  }

  function keys(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && panel?.kind === 'redirect') {
      e.preventDefault();
      void submit();
    }
  }

  const hint = $derived.by((): string | null => {
    const first = controls[0];
    const step = defaultFrom('fix', detail);
    if (first === 'pause') return t('Agents still working stop and start over when you continue.');
    if (first === 'continue') return t('Finished agents are reused. The rest run again.');
    if (first !== 'fix') return null;
    return openFindings
      ? tn(
          'Hands the failure and {n} open finding to a new attempt from {step}.',
          'Hands the failure and {n} open findings to a new attempt from {step}.',
          openFindings,
          { step },
        )
      : t('Hands the failure to a new attempt from {step}.', { step });
  });

  const pending = $derived.by((): string | null => {
    if (!pend || late) return null;
    const ends = pend.control === 'pause';
    if (pend.copy)
      return ends ? t('Copied. Waiting for the run to stop…') : t('Copied. Waiting for the run to restart…');
    if (ends) return t('Asked {session} to pause. Waiting for the run to stop…', { session: name });
    return pend.from
      ? t('Asked {session} to restart from {step}. Waiting for the new run…', {
          session: name,
          step: pend.from,
        })
      : t('Asked {session} to continue. Waiting for the new run…', { session: name });
  });
</script>

{#if run.outcome !== 'done'}
  <section class="block" aria-label={t('Steer this run')} data-testid="run-steer">
    <h2 class="label">{t('Steer this run')}</h2>
    {#if controls.length}
      <div class="row">
        {#each controls as control, i (control)}
          <Button
            size="sm"
            variant={i === 0 ? 'primary' : 'secondary'}
            {disabled}
            aria-expanded={control === 'redirect' ? panel?.kind === 'redirect' : undefined}
            onclick={(e) => void press(control, e)}>{t(LABEL[control])}</Button
          >
        {/each}
      </div>
    {/if}
    {#if waiting}
      <p class="meta" role="status" data-testid="run-steer-waiting">
        {t('{session} is waiting for your answer. Answer it, then steer.', { session: name })}
      </p>
      <Button size="sm" variant="ghost" onclick={() => void openRow(row, true)}>{t('Open session')}</Button>
    {:else if pending}
      <p class="meta" role="status" data-testid="run-steer-pending">{pending}</p>
    {:else if late}
      <p class="meta" role="status" data-testid="run-steer-late">
        {t('Nothing changed yet. Check what the session said.')}
      </p>
      <Button size="sm" variant="ghost" onclick={() => void openRow(row, true)}>{t('Open session')}</Button>
    {:else if hint && !panel}
      <p class="meta">{hint}</p>
    {/if}
    {#if !detail.steerable}
      <p class="meta" data-testid="run-steer-note">
        {t("This workflow doesn't take steering, so it can't be redirected or fixed from here.")}
      </p>
    {/if}
    {#if panel?.kind === 'copy'}
      {@const p = panel}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="panel" onkeydown={keys} data-testid="run-steer-copy">
        <p class="meta">{t("Kelta can't reach the Claude session that runs this. Paste this into it:")}</p>
        <pre class="text k-selectable" data-testid="run-steer-text">{p.text}</pre>
        <p class="meta k-selectable">
          {t('Reopen that session with {command}', { command: `claude --resume ${run.session_uuid}` })}
        </p>
        <div class="row">
          <Button size="sm" variant="primary" onclick={() => void copy(p)}>{t('Copy')}</Button>
          <Button size="sm" variant="ghost" onclick={close}>{t('Close')}</Button>
        </div>
      </div>
    {:else if panel?.kind === 'redirect'}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <form
        bind:this={form}
        class="panel"
        onkeydown={keys}
        onsubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        data-testid="run-steer-form"
      >
        <TextInput multiline label={t('What should change')} bind:value={note} />
        {#if note.length >= 1800}
          <p class="meta" class:over={note.length > NOTE_MAX}>{note.length} / {NOTE_MAX}</p>
        {/if}
        {#if steps.length}
          <Select
            label={t('Restart from')}
            options={steps.map((s) => ({ value: s, label: s }))}
            bind:value={from}
          />
        {/if}
        {#if ticket}
          <Toggle label={t("Add it to {key}'s description", { key: ticket.key })} bind:checked={append} />
        {/if}
        <div class="row">
          <Button type="submit" size="sm" variant="primary" disabled={!noteOk || busy}>
            {from ? t('Redirect from {step}', { step: from }) : t('Redirect')}
          </Button>
          <Button size="sm" variant="ghost" onclick={close}>{t('Cancel')}</Button>
        </div>
        <p class="meta">
          {from
            ? restart
              ? t('The run stops, then restarts from {step}. Earlier steps are reused.', { step: from })
              : t('Restarts from {step}. Earlier steps are reused.', { step: from })
            : restart
              ? t('The run stops, then starts again.')
              : t('Starts again.')}
        </p>
        {#if error && ticket}
          <p class="alert" role="alert">
            {t(
              "Couldn't update {key}: {error}. Turn off “Add it to {key}'s description” to redirect anyway.",
              {
                key: ticket.key,
                error,
              },
            )}
          </p>
        {/if}
      </form>
    {/if}
  </section>
{/if}

<style>
  .block {
    display: flex;
    flex-direction: column;
    gap: var(--k-s2);
    padding: var(--k-s3) var(--k-s5);
    min-width: 0;
  }
  .label {
    margin: 0;
    font: var(--type-label);
    color: var(--ink-2);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--k-s2);
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--k-s2);
    min-width: 0;
  }
  p {
    margin: 0;
  }
  .meta {
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .meta.over,
  .alert {
    color: var(--k-danger);
    font: var(--type-meta);
  }
  .text {
    margin: 0;
    max-height: 9rem;
    overflow: auto;
    padding: var(--k-s2);
    font: var(--type-code);
    color: var(--ink-1);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    background: var(--ground);
    border: 1px solid var(--rule-1);
  }
</style>

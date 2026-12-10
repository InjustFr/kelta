# Workflow contract

What a Claude Code workflow can tell Kelta, so that Kelta shows what a run works on (ticket, PR, branch), what it checked, what it decided and what it needs from you, without knowing the workflow. Kelta never reads a workflow-specific result shape (`result.status`, `args.ticket`, agent labels): everything below is opt-in and the same for every script.

## What every run gives, with no effort

Kelta reads what Claude Code already writes under `~/.claude/projects/<slug>/<session>/`, for any session, Kelta's or not:

| File | While running | Only at the end |
|---|---|---|
| `workflows/scripts/<name>-<run>.js` (script copy) | name, `meta.phases` titles and details | |
| session transcript, the `Workflow` tool call | `args` | |
| `subagents/workflows/<run>/journal.jsonl` | `started` (agent id, label, phase), then `result` with the agent's structured result, as each agent ends | |
| `agent-<id>.meta.json`, `agent-<id>.jsonl` | model, last assistant text, Bash commands and their exit status | |
| `workflows/<run>.json` (final record) | | `status`, `error`, `result`, `logs`, `phases`, `startTime`, `durationMs`, tokens and tool calls per agent |

From these Kelta builds, per run: the steps (the declared phases, then undeclared ones), the agents of each step with their times, what each agent is doing, its last 20 Bash commands, its result, the `log()` lines (final only) and the return value. `log()` lines are shown, never parsed.

`workflow_run_detail` also carries `changed`: the diff stat (files, insertions, deletions) of the last `worktree` fact's `path`, a git checkout on this Mac, against `<remote>/<base>` of the run's project, else `<base>`, else `origin/HEAD`. It is `null` for a missing path, a non-git dir, a branch-only fact or no base ref.

## The report channel

A workflow opts in by putting one well-known key, `kelta`, in any of three places:

```json
{ "kelta": { "v": 1, "facts": [ { "kind": "pr", "url": "https://github.com/acme/shop/pull/12" } ] } }
```

| Where | Read | Use it for |
|---|---|---|
| the run's `args` (`args.kelta`) | live, at launch | what is known before the run starts: subject, worktree, branch. Whoever launches the run writes it (Kelta's own launcher adds the subject) |
| an agent's structured result (`result.kelta`) | live, as soon as that agent ends | what that agent found out: the PR it opened, the checks it ran, its decisions and findings |
| the script's return value (`result.kelta`) | when the run ends | what is still open: it decides the final outcome |

Facts are attributed to their source (`args`, an agent and its step, or the return value) and read in that order: args, agent results in journal order, return value.

No extra agent turn and no call to Kelta: the script adds the optional `kelta` property to the schema of the agents that report, and returns the key. A run reports the same facts whether Kelta was running or not. Kelta's MCP `report_progress` (claims) and a `log()` prefix are deliberately not used.

JSON Schema of the `kelta` property, to paste into an agent's `schema`:

```json
{
  "type": "object",
  "properties": {
    "v": { "const": 1 },
    "facts": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["kind"],
        "properties": {
          "kind": { "enum": ["subject", "pr", "worktree", "check", "decision", "finding", "question", "failure", "note"] },
          "key": { "type": "string" },
          "url": { "type": "string" },
          "title": { "type": "string" },
          "project": { "type": "string" },
          "state": { "enum": ["open", "merged", "closed"] },
          "path": { "type": "string" },
          "branch": { "type": "string" },
          "name": { "type": "string" },
          "status": { "enum": ["passed", "failed", "running", "skipped"] },
          "command": { "type": "string" },
          "output": { "type": "string" },
          "what": { "type": "string" },
          "why": { "type": "string" },
          "text": { "type": "string" },
          "severity": { "enum": ["high", "medium", "low"] },
          "resolved": { "type": "boolean" },
          "options": { "type": "array", "items": { "type": "string" }, "maxItems": 10 },
          "reason": { "type": "string" },
          "step": { "type": "string" },
          "details": { "type": "string" }
        }
      }
    }
  }
}
```

## Fact vocabulary, v1

Every fact is an object with `kind`. Required fields are in bold.

| kind | fields | notes |
|---|---|---|
| `subject` | **`key`**, `url`, `title`, `project` | what the run works on (a ticket). `project` is a Kelta project id or name. The last one reported wins. Gives the run its ticket key, title and project; Kelta links the ticket by `key` |
| `pr` | **`url`**, `title`, `state` (`open`, `merged`, `closed`) | the last one wins. Kelta links the review when the url is `https://<host>/<owner>/<repo>/pull/<n>` (GitHub), `.../pulls/<n>` (Gitea), `.../pull-requests/<n>` (Bitbucket) or `.../-/merge_requests/<n>` (GitLab) and `<owner>/<repo>` is the code host repo of a configured project |
| `worktree` | `path`, `branch` | at least one of the two; the last one wins |
| `check` | **`name`**, **`status`** (`passed`, `failed`, `running`, `skipped`), `command`, `output` | tests, gate, lint, CI. `output` keeps its last 4000 characters |
| `decision` | **`what`**, `why` | |
| `finding` | **`text`**, `severity` (`high`, `medium`, `low`; anything else reads as none), `resolved` (default false) | |
| `question` | **`text`**, `options` (at most 10) | something only you can answer |
| `failure` | **`reason`**, `step` (a step title), `details` | |
| `note` | **`text`** | |

Limits: strings are trimmed and control characters other than newline and tab are removed. Over-long strings are cut with `…`: 200 characters for short fields (`key`, `title`, `project`, `name`, `command`, `branch`, `step`, an option), 2000 for prose (`what`, `why`, `text`, `reason`, `details`), 2048 for a `url`, 1024 for a `path`. A fact with a missing required field, an unknown `kind` or an unknown `check` status, or that is not an object, is dropped. A `pr` whose url does not start with `http://` or `https://` is dropped; a `subject` keeps the fact without its url. At most 500 facts are kept per run (the last 500). Dropped facts are counted in `ignored_facts`, and a `kelta` value that is not an object holding a `facts` array counts as one.

`v` absent or `1` is v1. A higher `v` is read the same way, best effort: known kinds and fields only, never an error.

## Outcome

The outcome of a run does not depend on the workflow:

| Condition | Outcome |
|---|---|
| no final record yet | `running` |
| status `killed` | `stopped` |
| any status other than `completed` (a crash) | `failed` |
| `completed`, and the return value reports a `question` | `needs_you` (wins over a failure: you can unblock it) |
| `completed`, and the return value reports a `failure` | `failed` |
| otherwise | `done` |

Questions and failures that agents report mid-run are history, shown in the run's detail, and never set the outcome: the script states what is still open in its return value. The reason shown for a failed run is the final record's error, else the reason of the last `failure` in the return value.

## Minimal example

```js
export const meta = {
  name: 'fix-ticket',
  description: 'Fix one ticket and open a PR',
  phases: [{ title: 'Code', detail: 'implement and test' }, { title: 'Review', detail: 'read the diff' }],
}

const KELTA = {
  type: 'object',
  properties: {
    v: { const: 1 },
    facts: { type: 'array', items: { type: 'object', required: ['kind'] } },
  },
}

// args.kelta is written by whoever launches the run: Kelta does it for the runs it starts.
const code = await agent('Implement ' + args.ticket.key + ', run the tests, open a PR.', {
  label: 'code ' + args.ticket.key,
  phase: 'Code',
  schema: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      kelta: KELTA,
    },
    required: ['summary'],
  },
})
// The agent ends with, for example:
// { summary: '...', kelta: { v: 1, facts: [
//   { kind: 'pr', url: 'https://github.com/acme/shop/pull/12', state: 'open' },
//   { kind: 'check', name: 'unit tests', status: 'passed', command: 'pnpm test' },
//   { kind: 'decision', what: 'Retry three times', why: 'consumers dedupe by delivery id' } ] } }

const review = await agent('Review the diff of the PR for the ticket.', {
  label: 'review',
  phase: 'Review',
  schema: { type: 'object', properties: { blocking: { type: 'boolean' } }, required: ['blocking'] },
})

return {
  summary: code.summary,
  kelta: {
    v: 1,
    facts: review.blocking
      ? [{ kind: 'question', text: 'The review found a blocking issue. Ship anyway?', options: ['Ship', 'Fix first'] }]
      : [],
  },
}
```

Launched with `args = { ticket: { key: 'SHOP-12' }, kelta: { v: 1, facts: [{ kind: 'subject', key: 'SHOP-12', title: 'Retry webhooks', project: 'shop' }] } }`, this run shows on Home as SHOP-12, with its PR, its check and its decision, and ends `needs_you` when the review blocks.

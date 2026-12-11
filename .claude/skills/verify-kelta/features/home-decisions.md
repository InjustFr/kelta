# Home: decisions

Home (`header-home`) is the list of all work, one lane per project, with a headline that counts what needs the user ("1 needs you, 3 failed, 2 your turn, ...") and one decision panel on top: the question Claude asks, or a failed run, shown with numbered answers. The user answers with a digit or a typed reply without opening the session.

## Sub-features

- `home-headline` counts per state, each part filters the list (`home-headline`).
- `home-panel` shows the first decision with its kind in `data-kind` (`question`, `turn`, `failed`) and "N of M" in `decision-meta`.
- `home-answer` a digit key answers with the matching option; the answer is sent after its Undo toast.
- `home-step` Space moves to the next decision.
- `home-drop` Meta+Backspace drops a failed row (asks to confirm).

## How to get to it (user POV)

- Click `Home` in the header (`header-home`), or press Meta+0.
- Focus lands on the list (`home-listbox`). J and K move, Enter opens the row, Space cycles decisions, 1 to 9 answers, R writes a reply.

## Driving it with verify

Preconditions: `verify up` done. The runnable recipe is `steps/home-answer.mjs`.

- **Set up a question.** The default fixtures have no question decision, so make one: set `claude.question = { question, options, body_html: null }` on session `...0001` in `window.__keltaMock.state.sessions`, then `mock.emit({type: 'session.updated', session})`. This is setup, not the action under test.
- **Open Home.** Click `header-home`; expect `home-listbox` focused and `decision-panel` visible.
- **Reach the question.** Press Space until `decision-panel` has `data-kind="question"`. Expect `decision-question` to read your text and three `decision-option` buttons.
- **Answer.** Wait 400 ms, press `2`. Expect a toast `Answered: Stripe` in `toasts` and the panel to move to the next decision.
- **Proof.** The answer is held while the Undo toast shows. Dismiss it (`__kelta.stores.toasts.dismiss(undoId)`) and expect `calls()` to contain a `session_write` for that session whose bytes spell the option text (`Stripe`). Screenshots `1-question.png`, `2-answered.png`.

## Gotchas

- A digit pressed within 300 ms of the panel changing is ignored on purpose; wait before pressing.
- No `session_write` appears until the Undo toast is dismissed or expires. Asserting right after the key press fails.
- `session_write` data is an object of byte values, not a string: rebuild it with `String.fromCharCode(...Object.values(data))`.
- Order of decisions is by kind, not by time: with the fixtures the failed run comes before the question.
- The real "Needs you" signal comes from Claude hooks through the core. The mock only proves the UI side.

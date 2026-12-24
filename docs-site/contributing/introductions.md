# Introductions

The [Learn](../guide/features/learn.md) page shows two kinds of content. Both are typed data with tests, so a change to a text needs no change to a component.

| Content | Where |
|---|---|
| What each tool does, how they work together | `src/lib/toolFacts/` |
| Step-by-step introductions | `src/lib/learn/content/` |

`docs-site/guide/how-the-tools-fit.md` is made from `src/lib/toolFacts/`. Do not edit it. Run `bunx vitest run src/lib/toolFacts -u` after a change.

## Write a step

```ts
{
  id: 'claim',
  title: 'Take an issue before you start',
  text: { manager: '…', developer: '…' },
  task: 'Select **Claim**.',
  done: 'The issue is in progress and has left the list of what can start.',
  place: { state: { view: 'ready' }, issue: { id: 'harbor-9k2.3' }, mark: { tour: 'issue-claim' } },
  goal: { type: 'issue', id: 'harbor-9k2.3', status: 'in_progress' },
  topic: 'beads.claim',
}
```

- **One idea and one thing to do.** `text` says what is on the screen and why it matters. `done` says what changed.
- **`place`** is where the step starts: the view, the open issue, and the part to outline. A mark is a `data-tour` attribute in the app, with `data-tour-item` if there are several.
- **`goal`** is how BeadSpec+ sees that the reader did it. It must not be met before they act.
- **`changes`** prepares the sample issues. Every step can be opened on its own, so it cannot rely on what the reader did before.
- **`settings`** of a place opens that page of the settings window.
- **`tracker`** of an introduction connects the sample to a made-up Jira. **`trackerRead`** of a place reads it first.
- **`commands`** are shown to developers only, and are checked against the recorded help of the tools.
- The last step has the id `check`. It asks for something without an outline.

Write a separate text for project managers if the developer text needs code words. Texts for managers have no code, commands or GitNexus; a test checks this.

Then add what a reader does to `ACT` in `tests/ui/learn.ui.ts`. The test goes through every step for both readers and fails if a step is already done, cannot be done, or outlines nothing.

## The sample project

The sample is the whole app in a frame of its own, with the backend of the [browser demo](./testing.md#browser-demo).

- `vite.sample.config.ts` builds it into `dist/sample/`, apart from the real app. It renames Tauri's bridge in the code, so the sample cannot call the real backend.
- `src/sample/storage.ts` keeps its settings in memory, apart from those of the reader.
- `src/lib/learn/sample.ts` is what the Learn page and the sample agree on.

`src/components/learn/SampleProject.tsx` shows the same sample in the whole window, without steps. `openSampleProject()` opens it.

`bun run dev` and `bun run demo` serve it below `/sample/`. `bun run build:web` builds both.

## Open an introduction from elsewhere

```ts
import { openIntroduction } from '../stores/learn'

openIntroduction('beads') // where the reader stopped
openIntroduction()        // the list
```

## Arrows in pictures

Put a picture with arrows in `Flow`, and draw each arrow with `FlowLine` (`src/components/explainer/Flow.tsx`). A dot travels once along each line, in the order of `step`, when the picture comes into view, and again on hover or focus. It stays away if the system asks for less motion.

The movement adds no information. The text next to an arrow has to say what moves, and whether a person has to do it.

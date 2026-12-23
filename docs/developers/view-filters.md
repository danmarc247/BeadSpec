# Filters in views

Every view that lists things uses the same filters: one matching module, one hook and one bar. A view only describes its filters as data.

| Part | Where |
|---|---|
| Matching, counting, sorting, reading saved state | `src/lib/view-filters/` (no React) |
| State per project and view | `src/hooks/useViewFilters.ts`, saved in `layout.json` under `viewFilters` |
| Search, menus, chips, number of matches | `src/components/filters/ViewFilterBar.tsx` |
| "Nothing matches these filters" | `src/components/filters/NoMatches.tsx` |

## Example

A test runs this example and checks that it is the same as `src/test/viewFiltersExample.tsx`.

```tsx
import { NoMatches } from '../components/filters/NoMatches'
import { ViewFilterBar } from '../components/filters/ViewFilterBar'
import { EmptyState } from '../components/ui/EmptyState'
import { Icon } from '../components/ui/Icon'
import { useViewFilters } from '../hooks/useViewFilters'
import { defineFilters } from '../lib/view-filters'

interface Session { id: string; title: string; agent: string | null; running: boolean; startedAt: string }

const sessionFilters = defineFilters<Session>({
  noun: ['session', 'sessions'],
  text: session => [session.title, session.id],
  filters: [
    { kind: 'choice', id: 'agent', label: 'Agent', value: session => session.agent ?? '', optionLabel: name => name || 'No agent' },
    { kind: 'yes-no', id: 'running', label: 'State', yes: 'Running', no: 'Stopped', value: session => session.running },
    { kind: 'date', id: 'started', label: 'Started', presets: ['today', '7d', '30d'], value: session => session.startedAt },
  ],
  sorts: [
    { id: 'newest', label: 'Newest first', by: session => Date.parse(session.startedAt), descending: true },
    { id: 'title', label: 'Title', by: session => session.title },
  ],
})

export function SessionList({ sessions }: { sessions: Session[] }) {
  const view = useViewFilters('example-sessions', sessionFilters, sessions)
  if (view.total === 0) return <EmptyState icon={<Icon name="Clock" />} title="No sessions yet" />
  return (
    <>
      <ViewFilterBar view={view} />
      {view.rows.length === 0
        ? <NoMatches view={view} />
        : <ul>{view.rows.map(session => <li key={session.id}>{session.title}</li>)}</ul>}
    </>
  )
}
```

## Rules

- **Name the rows** in `noun`. The bar, the count and the no matches state use it.
- **Pass all rows.** Filter before paging or virtualising. If the backend returns only a part, say so in the view.
- **Create the definition once**, outside the component, and pass the same array between renders. A new definition or array is indexed again.
- **Offer only what the data has.** Leave a filter out if nobody would use it. The bar already hides a menu in which each option keeps every row, or none.
- **Keep three states apart:** no data yet (`total === 0`), nothing matches (`rows.length === 0`), and an error.
- **Use the words of the rows.** A filter must not say "Beads" where the row says "bd".
- **Do not rename ids** of views, filters, sort options or values without a reason: saved filters refer to them. Unknown ones are dropped without an error.
- **Rows without a value:** return `''` and name it with `optionLabel`, as "No agent" above.
- **Dates** are ISO text or milliseconds. A date without a time (`2026-11-05`) is that day in the user's own time zone.
- **Numbers as dates** are milliseconds. Memory entries, reviews and OpenSpec changes have seconds, so multiply by 1000.
- **Filters that are on from the start** go in `start`, for example to hide archived changes. They appear as a chip, and "Clear all" switches them off for good.

Search ignores case and needs every word, in any order and in any of the texts. Values of one filter are alternatives; different filters must all match. Counts ignore the other filters, so that no option disappears.

## Existing views

| View | Status | Search | Filters | Sort | Why |
|---|---|---|---|---|---|
| Health: Formulas | done | name, description | type, location, needs input | name, most steps | Few fields, all reported by `bd formula list` |
| Activity | done | summary, issue, source, event, details | source, event, when | none | A live feed has one order. History is kept for seven days, so longer periods are pointless |
| Issue tracker | done | issue key, bead ID, titles, assignee | match, finished, assignee | match, issue number, title | Differences come first. Starts with unfinished work |
| All | to do | id, title | status, priority, type, assignee, labels by prefix, updated | priority, updated, created, title | The largest list, and labels carry branch, area and change. Starts with open and in progress |
| Focus | to do | id, title | status, priority, type, labels | as All | The assignee is fixed by the view |
| Ready | to do | id, title | priority, type, assignee, labels | priority, created | Every issue is open, so a status filter does nothing |
| OpenSpec changes | to do | name, specs | status, spec, archived, has design, changed | last changed, name, progress | Finished changes pile up. Starts without archived ones |
| Epic dashboard | to do | id, title | status, priority, assignee | priority, title | Finds what is stuck within one epic |
| Human queue | to do | id, title, question | none | listed order | Short by nature; search is enough |
| Processes | to do | name, cluster | cluster | cluster, name, most steps | Hundreds of flows. The cluster is the only grouping |
| Memory | to do | key, body | type, issue, branch, when | newest, best match | Structured keys already hold these parts. The namespace tree stays |
| Health: Checks | none | | | | Five fixed checks |
| Health: Worker findings | to do | title, note | worker, priority, status, found | priority, newest | One worker can file many. Starts with open ones |
| Health: Sessions | to do | name, id | saved automatically, created | newest, name | Automatic snapshots hide the few that were made by hand |
| Health: Reviews | to do | title, body | kind, branch, pull request, when | newest, title | Replaces its own search and kind buttons |
| Issue: Activity tab | to do | text, person | kind of entry, person | newest, oldest | Comments get lost between field changes |
| Issue: Dependencies, Impact | none | | | | A graph and a report, not lists |
| Command palette, issue picker, project switcher | none | own search | | | Search is all they do |

"To do" views that already have filters keep them until they move to this module. The issue list should move last: it also has grouping, a workspace scope and filters in the URL.

## Planned views

Based on the recorded Gas City 1.5.3, pack catalogue and GitNexus 1.6.12 output. Check them against the final data of each view.

| View | Search | Filters | Sort | Why |
|---|---|---|---|---|
| Progress | change or epic | state (on track, stuck, done), kind | least complete, last changed | Answers "what is stuck" first |
| Gas City: Agents | name, project | state, provider, pack, project, pool | name, state | Shows who is running, and where |
| Gas City: Sessions | title, name | state, project, agent, provider, waiting for you, last active | last active, created | Sleeping sessions outnumber running ones |
| Gas City: Projects (rigs) | name, path | running agents, suspended | last activity, name | Usually a short list |
| Gas City: Convoys | id, title | status, blocked, created | least complete, newest | Closed convoys stay in the list |
| Gas City: Mail | subject, body, sender | unread, from, to, project, sent | newest | Mail for you comes before mail between agents. Starts with "to you" |
| Gas City: Orders | name, description | trigger, last result, due, enabled, housekeeping | next run, name | 22 of 25 orders were built-in housekeeping. Starts without them |
| Gas City: Runs | title, formula, target | status, formula, project, started | newest, longest | Failed and waiting runs need attention first |
| Gas City: Formulas | name, description | needs input, was run | name, most runs | The same idea as Health: Formulas |
| Gas City: Activity | subject, who, type | type, who, when, housekeeping | newest | Housekeeping filled most of the recorded log. Starts without it |
| Packs: Catalogue | name, description | installed, update available, source | name, latest release | "Do I have it, and is it current?" |
| Packs: Installed | name, source | update available, direct or needed by another pack | name | Shows what can be updated or removed |
| OpenSpec: Requirements | title, text, scenario | review state, kind of change, spec, has comments | document order | What still needs a decision |
| OpenSpec: Specs | name, requirement | changed by an open change, number of requirements | name, last changed | Links a spec to the work on it |
| OpenSpec: Validation | change, error text | result, change | failed first, newest | Errors matter, passes do not |
| GitNexus: Code flows | name, entry file | area, type, number of steps | most steps, name | Labels repeat, so the entry file is needed to tell flows apart |
| GitNexus: Symbol callers | name, file | relation, distance, file | nearest, name | Popular symbols have hundreds of callers |
| GitNexus: Areas | name | none | most symbols, name | A few dozen rows |
| GitNexus: What a task touches | symbol, file | risk, kind of change, flow | highest risk | Puts the risky parts first |

A filter on a number needs groups, such as "1 to 5 steps", as values of a choice.

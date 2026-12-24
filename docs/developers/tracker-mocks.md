# Mock issue trackers

Local stand-ins for Linear, Jira, GitHub Issues and GitLab Issues. Use them to build and test the tracker integration without an account. They implement the part of each API that `bd` 1.4.1 uses.

The sample issues are in `test-data/harbor/trackers.json`. The mocks, the tests and the browser demo (`src/demo/trackers.ts`) all read that file.

## Start the mocks

You need Node.js 24 or later and `bd`.

```bash
bun run mock:trackers
```

This starts four servers on free ports of 127.0.0.1 and creates a disposable project that is connected to them. Type `bd` commands without `bd`:

```text
bd linear sync --pull --json
bd jira status
bd github sync --pull-only --dry-run
```

Arguments are split at spaces, so quotes do not work. Ctrl+C stops the servers and deletes the project.

While the servers run, you can look at them and change them over HTTP:

| Request | Effect |
|---|---|
| `GET /_mock/requests` | Every API request so far, without credentials |
| `GET /_mock/issues` | The issues as they are now |
| `POST /_mock/edit` `{"number": 104, "fields": {"title": "New title"}}` | Changes an issue, as if somebody did it in the tracker |
| `POST /_mock/fail` `{"fault": "rate-limit", "times": 2}` | Makes the next requests fail: `wrong-token`, `rate-limit`, `server-error`, `timeout` or `malformed`. Without `times`, all fail until the reset |
| `POST /_mock/reset` | Restores the issues, and forgets requests and failures |

In a test, call `startMock(id)` from `scripts/trackers/mock.ts`. It has the same functions.

Options make a mock behave like the server of a company:

| Option | Effect |
|---|---|
| `folder: '/gitlab'` | The whole server is in this folder. Other addresses answer with 404 |
| `project: 'group/subgroup/name'` | Another path or key of the project |
| `dataCenter: true` | Jira Data Center: accepts only a personal access token and version 2 of the API |
| `enterprise: true` | GitHub Enterprise: the web pages are not in a folder named `github.com`. Add `folder: '/api/v3'` for GitHub Enterprise Server |

## Run the tests

```bash
bun run test:unit       # Includes the tests of the mocks themselves
bun run test:trackers   # Runs the real bd against the mocks, about 4 minutes
```

`test:trackers` also runs the reader of BeadSpec+ (`src-tauri/src/trackers`) against the mocks: `scripts/trackers/reader.integration.ts` starts them and `src-tauri/tests/trackers.rs` has the tests. This part needs Rust, but not `bd`. The certificates of a company's own authority and proxies are tested in `src-tauri/tests/tracker_network.rs`, which needs no mocks.

`test:trackers` skips the tests that need `bd` if it is not installed. In CI that is an error. The integration workflow runs it on Linux and Windows.

## Send bd to another address

`bdSettings` in `scripts/trackers/bd.ts` has the complete settings. These set the address:

| Tracker | Setting | Environment variable | What bd 1.4.1 needs |
|---|---|---|---|
| Linear | `linear.api_endpoint` | `LINEAR_API_ENDPOINT` | Both. With the variable alone, bd contacts api.linear.app |
| Jira | `jira.url` | `JIRA_URL` | Both |
| GitHub | `github.url` | `GITHUB_API_URL` | The variable is enough |
| GitLab | `gitlab.url` | `GITLAB_URL` | The variable is enough |

The variable confirms an address the first time bd uses it.

Linear sign-in with OAuth cannot be redirected, because its address is fixed in the source code of bd. Use an API key.

## Nothing leaves this computer

`runBd` and `runTracker` start `bd` with these safeguards:

- An isolated home folder.
- No tracker settings, credentials or proxies from your environment.
- A proxy that refuses every connection. A wrong setting makes the command fail, and the test reports the host.

`connect` also refuses any address other than 127.0.0.1. Always use these functions, and never start `bd <tracker>` in a test directly.

## Add a case

**A sample issue:** add it to `trackers.json`. To link it, set `bead` to an ID from `issues.jsonl`. Link each bead to one tracker only, and use only `.example` addresses. `test-data/trackers.test.ts` checks this. Some tests count issues, so run `test:trackers` too.

**Something bd does:** add a test to `scripts/trackers/bd.integration.ts`. Each test gets its own copy of the project. A bead has an issue in one tracker only, so this example belongs in the `if (id === 'linear')` block:

```ts
it('pulls a new title', async () => {
  const project = harness.project()
  const { number } = harness.mock.issueOf('harbor-9k2.4')
  harness.mock.edit(number, { title: 'New title', updatedAt: soon() })
  expect((await project.pull()).code).toBe(0)
  expect(await project.bead('harbor-9k2.4')).toMatchObject({ title: 'New title' })
})
```

**An API operation:** add it to the tracker's file, such as `scripts/trackers/jira.ts`, and test it in `mock.test.ts`. A mock answers an unknown operation or filter with an error, so that a new version of `bd` cannot pass by accident.

## Mistakes in bd

Tests that start with `KNOWN DEFECT` describe mistakes in `bd` 1.4.1 that BeadSpec+ has to guard against. The most important ones:

- A pull replaces the metadata of a bead, including the Gas City route, and removes labels that the tracker does not have.
- Jira and GitLab: a refused push ends with exit code 0. Check `errors` in the JSON.
- Jira: a closed bead is sent as "To Do", and the next sync opens the bead again.
- GitHub Enterprise: every push creates the issue again if the address does not contain `github.com`.

If such a test fails after an update of `bd`, the mistake may be fixed. Check the guard in BeadSpec+, then change the test.

## Limits

- The mocks follow what `bd` sends and reads. They are not a copy of the real services, so test against a real account before a release.
- Not included: comments, GitLab work items (`gitlab.project_path`), and pull requests other than those in GitHub's issue list.
- The web addresses of Linear and GitHub issues contain `linear.app` and `github.com` as a folder, because `bd` recognises only such links.

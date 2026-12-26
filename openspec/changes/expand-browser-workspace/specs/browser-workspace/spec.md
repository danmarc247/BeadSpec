## Purpose
Make everyday issue management possible from a browser connected to WSL.

## ADDED Requirements

### Requirement: Issue lifecycle
A project editor SHALL be able to create and triage individual issues subject to the desktop policy.

#### Scenario: Authorized work
- **WHEN** an editor creates an issue and changes status, priority, assignee or labels
- **THEN** the project reflects each accepted edit and reports stale conflicts

#### Scenario: Wrong grant
- **WHEN** a reader or an editor for a different project attempts a write
- **THEN** no issue changes

### Requirement: Browser navigation
The browser SHALL offer working views and explain how to open a project.

#### Scenario: First visit
- **WHEN** no project is selected
- **THEN** the browser explains selection and host discovery without requesting native setup

#### Scenario: Unsupported tools
- **WHEN** a tool cannot run in this browser session
- **THEN** primary navigation omits its unavailable view

### Requirement: Project metadata
Git, Gas City and saved cost summaries SHALL be restricted to project roots supplied by the host. No command execution, prompts or credentials are exposed by these reads.

#### Scenario: An observer adds a folder
- **WHEN** a browser adds another folder to its observer list
- **THEN** the folder does not gain access to scoped metadata

#### Scenario: Opening the server without a private link
- **WHEN** a visitor opens Web View without credentials
- **THEN** the page explains where to get access on WSL, Linux and desktop, and keeps pasted private URLs out of authentication requests

### Requirement: Browser issue lookup
Web View SHALL use desktop issue ranking, duplicate suggestions and dependency summaries for host-authorized projects without granting writes.

#### Scenario: An editor creates a child issue
- **WHEN** an editor types a title and searches for a parent
- **THEN** the browser shows similar issues and allows selection by title or ID

#### Scenario: Reader inspects related work
- **WHEN** a reader searches or opens linked issues
- **THEN** the results are limited to the requested authorized project and include the same dependency links as desktop

### Requirement: Portrait workflows
Web View SHALL share its project workflows with desktop and keep core actions reachable at iPhone portrait widths.

#### Scenario: Touch navigation and editing
- **WHEN** a user signs in, chooses a project and opens a form in portrait
- **THEN** the user can navigate, search for a parent and submit the form without horizontal page scrolling

### Requirement: Shared command transport
Both clients SHALL use the same generated command arguments and result shapes. Web View SHALL only transmit supported operations to the same origin.

#### Scenario: An unsupported desktop operation is requested
- **WHEN** a browser calls a desktop-only command
- **THEN** the browser reports that the operation is unavailable without sending its arguments

### Requirement: Browser session boundary
Web View SHALL mount the workspace only after authentication, and remove cached queries and open workspace UI on disconnect or session refusal. Locally saved drafts SHALL survive disconnect.

#### Scenario: An editor reconnects as a reader
- **WHEN** an editor disconnects and enters a reader token
- **THEN** the login page has no workspace or active shortcuts, the new session checks access again, and the previous editor controls stay unavailable

### Requirement: Narrow browser navigation
In a narrow Web View, opening an issue from its list SHALL make the list reachable with browser Back. Forward SHALL restore the detail within the same project. Hidden tabs SHALL stay out of list URLs. Repeated tab changes SHALL reuse the detail history entry.

#### Scenario: Return to the same results
- **WHEN** a reader opens an issue from a filtered list and navigates Back
- **THEN** the list retains its filters and position, and reloading the list does not open a hidden issue

### Requirement: Current issue search results
Issue search SHALL prevent selection of results belonging to a previous query while the new query is pending.

#### Scenario: Quickly replacing a search
- **WHEN** an operator replaces a query before the next response arrives
- **THEN** previous matches are unavailable for selection

### Requirement: Browser issue capabilities
The issue panel SHALL offer only available tabs. The browser SHALL preserve the project Git summary without exposing desktop-only code changes or GitNexus impact.

#### Scenario: An editor inspects an issue on a phone
- **WHEN** a project has Git and GitNexus enabled
- **THEN** the browser shows Details, Dependencies and Activity by default and omits Code changes and Impact

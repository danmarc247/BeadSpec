## MODIFIED Requirements

### Requirement: Project health view accessible from navigation
The top navigation SHALL offer a Health view with Checks selected by default and a Sessions tab showing the `session-snapshot-timeline` timeline. Checks SHALL run `bd preflight`, `bd doctor`, `bd lint`, `bd stale`, and `bd orphans` in order against the active project root. Each named section SHALL show stdout and stderr for its command.

#### Scenario: User opens Health view
- **WHEN** the user navigates to the Health view
- **THEN** the Checks tab is shown by default
- **AND** the tab strip exposes a "Sessions" tab the user can switch to without leaving the view

#### Scenario: User switches to Sessions sub-tab
- **WHEN** the user clicks the "Sessions" tab
- **THEN** the Checks markup is hidden and the Sessions timeline is rendered in its place
- **AND** the "Re-run" button is hidden (each tab owns its own refresh control)

#### Scenario: User switches back to Checks sub-tab
- **WHEN** the user clicks the "Checks" tab while on Sessions
- **THEN** the Sessions content is hidden, the Checks content and the "Re-run" button are shown again

#### Scenario: No project connected
- **WHEN** the user opens Health view with no project connected
- **THEN** Checks SHALL show "Connect a project to run health checks" and Sessions SHALL show "Connect a project"
- **AND** neither tab SHALL run checks or fetch snapshots

#### Scenario: All checks pass
- **WHEN** all five commands exit with code 0 and no issues
- **THEN** the view shows a green "All checks passed" summary

#### Scenario: One check fails
- **WHEN** a check exits with a non-zero exit code
- **THEN** its section is rendered with an error indicator and the full stdout/stderr output visible

#### Scenario: bd binary is not found
- **WHEN** the `bd` binary cannot be resolved on PATH
- **THEN** the Health view SHALL display an instructional "bd CLI not found" message and no check sections

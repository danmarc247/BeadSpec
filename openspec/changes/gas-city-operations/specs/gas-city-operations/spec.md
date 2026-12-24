## Purpose
Operators can inspect city workflows and health and act on pending work in context.
## ADDED Requirements
### Requirement: Inspect a city
BeadSpec+ SHALL distinguish unavailable, empty and populated results for formulas, health, services, waits and convergence loops.
#### Scenario: An endpoint is unavailable
- **WHEN** a city lacks one endpoint
- **THEN** other supported panels remain usable and missing data is labelled
### Requirement: Act in context
City changes SHALL require explicit user input and be scoped to the selected city.
#### Scenario: A user chooses a formula
- **WHEN** a formula is selected for dispatch
- **THEN** confirmation identifies that formula before dispatch
### Requirement: Live supervision
Activity and session updates SHALL tolerate a missing event stream.
#### Scenario: Streaming fails
- **WHEN** the supervisor cannot stream
- **THEN** periodic reads continue

### Requirement: Start a manual loop
Operators SHALL be able to start a manual convergence loop from an agent with a formula from the matching city or rig.

#### Scenario: Confirm a loop
- **WHEN** the operator selects a formula and confirms the agent and scope
- **THEN** the app checks the formula inputs against the current catalogue and starts a manual loop limited to five iterations

### Requirement: Advanced operator controls
Operators SHALL be able to set loop limits and executable gate and event scripts, configure provider launch settings and submit a reviewed registry request.

#### Scenario: The checkout changes
- **WHEN** a publish preview changes before submission
- **THEN** the app blocks the submission and asks for a fresh review

#### Scenario: Automatic gates
- **WHEN** a condition or hybrid gate is chosen
- **THEN** the operator must supply a script and acknowledge execution before starting

#### Scenario: Provider changes
- **WHEN** an operator edits launch settings
- **THEN** confirmation identifies the provider and changes without reading existing secrets

### Requirement: Inspect GitHub monitors
The operator SHALL be able to query configured GitHub pull request monitors and confirm repair bead creation per monitor.

#### Scenario: Inspect GitHub
- **WHEN** a user opens the GitHub report
- **THEN** all observed pull requests appear without creating beads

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

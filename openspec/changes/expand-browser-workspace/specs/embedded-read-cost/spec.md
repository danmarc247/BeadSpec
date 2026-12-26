## Purpose
Keep large embedded projects usable without discarding issue content or history.

## ADDED Requirements

### Requirement: Efficient detail reads
Reading an issue SHALL preserve dependency and issue details while avoiding unnecessary work.

#### Scenario: External change
- **WHEN** an external edit is read in a 100000 issue project
- **THEN** the edited value appears and the benchmark reports time and memory for comparison

# openspec-store-controls Specification

## Purpose

Covers browsing external OpenSpec planning stores and requiring explicit confirmation before running local store or workset actions.

## Requirements

### Requirement: Browse external planning
The application SHALL scope list and detail requests to the selected store.

#### Scenario: Explicit store
- **WHEN** a user chooses a registered store and a spec
- **THEN** the app shows the spec from that store without changing project bindings

### Requirement: Confirm local actions
The application SHALL preview local store creation, binding, unbinding, multi-folder workset creation and opening a saved workset.

#### Scenario: Workset changes
- **WHEN** a saved workset changes after preview
- **THEN** opening it requires a new review

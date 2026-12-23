# Dependency Graph Specification

## Purpose

Defines the dependency view of the selected task: a graph that reads from left to right, and a list with the same content. The graph is built with React Flow and allows pan/zoom navigation and click-to-open task details.

---

## Requirements

### Requirement: Interactive Dependency Graph Canvas

The system SHALL render an interactive node-graph visualization of the selected task's dependency tree as a tab within the detail panel.

#### Scenario: User opens the Dependencies tab
- **WHEN** the user clicks the "Dependencies" tab in the detail panel
- **THEN** the selected task SHALL be shown between the tasks it waits for (left) and the tasks that wait for it (right)
- **AND** the columns SHALL carry the headings "Needed first", "This item" and "Can start after it"
- **AND** one sentence SHALL say whether something stands in its way and how many tasks can start when it is closed

#### Scenario: Further levels
- **WHEN** a shown task has more tasks behind it
- **THEN** its card SHALL show how many, and the user SHALL be able to show and hide them

#### Scenario: Parent and related tasks
- **WHEN** a task has parent or related links
- **THEN** they SHALL NOT be drawn as blocking links
- **AND** they SHALL be named above the graph and in the list

#### Scenario: Task with no dependencies
- **WHEN** the selected task has no dependencies and no dependents
- **THEN** the tab SHALL show the message "No dependencies"

---

### Requirement: List View

The system SHALL offer the content of the graph as a list, so that it can be read without a drawing.

#### Scenario: User switches to the list
- **WHEN** the user activates "Show as list"
- **THEN** the same tasks SHALL be listed under the same headings, and the choice SHALL be remembered

#### Scenario: Little room or many tasks
- **WHEN** the user has not chosen a view
- **AND** the pane is narrower than 480 px, lower than 320 px, or more than 50 tasks are shown
- **THEN** the list SHALL be shown first

---

### Requirement: Node Visual Encoding

Each node SHALL show the task's ID, title, priority and state, and SHALL say the state in words.

#### Scenario: State of a task
- **WHEN** a task is shown in the graph or the list
- **THEN** its state SHALL be shown as a sign together with text
- **AND** the selected task SHALL be the only one with an outline

#### Scenario: Task that waits
- **WHEN** a task waits for another open task
- **THEN** it SHALL be shown in a neutral colour as waiting, not as a warning

#### Scenario: Task that is stuck
- **WHEN** a task has status Blocked although nothing open stands in its way
- **THEN** it SHALL be shown in the warning colour, because a person must act

#### Scenario: Closed task
- **WHEN** a shown task is closed
- **THEN** it SHALL have a check sign and its text SHALL keep full contrast

---

### Requirement: Graph Navigation and Interaction

The system SHALL allow the user to navigate the graph and open task details directly from graph nodes.

#### Scenario: User clicks a node in the graph
- **WHEN** the user clicks on a task node in the graph
- **THEN** the detail panel SHALL load that task's details
- **AND** the breadcrumb SHALL update to reflect the navigation path
- **AND** the graph SHALL re-center on the newly selected node and redraw its dependency context

#### Scenario: User pans the graph
- **WHEN** the user drags or scrolls on the graph canvas
- **THEN** the graph SHALL pan smoothly

#### Scenario: User zooms the graph
- **WHEN** the user pinches on the graph canvas or uses the zoom buttons
- **THEN** the graph SHALL zoom in or out
- **AND** there SHALL be a "Show everything" button that fits all nodes
- **AND** an overview map SHALL appear only when the graph does not fit, outside of the canvas

#### Scenario: Keyboard
- **WHEN** the user moves through the graph with the keyboard
- **THEN** every card and its actions SHALL be reachable, and a card outside of the visible area SHALL be moved into view

---

### Requirement: Real-Time Graph Updates

The system SHALL update the dependency graph in real time when task statuses or dependencies change.

#### Scenario: A dependency's status changes while the graph is open
- **WHEN** a real-time sync event updates a task visible in the current graph
- **THEN** that node's visual encoding SHALL update without reopening the tab
- **AND** the graph layout SHALL NOT re-run unless the dependency structure itself changed

#### Scenario: A new dependency edge is added
- **WHEN** a real-time sync event indicates a new dependency relationship
- **THEN** the new edge and possibly a new node SHALL be added to the graph

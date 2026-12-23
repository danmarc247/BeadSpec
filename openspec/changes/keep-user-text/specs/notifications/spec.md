## MODIFIED Requirements

### Requirement: Human Queue Decision Popover

The system SHALL provide a popover anchored to the human-queue chip that lists issues waiting for a decision and allows the user to answer, close without answering, or view each one. It SHALL say that answering closes the issue. It SHALL keep an issue in the list until `bd` has confirmed the action.

#### Scenario: User opens the decision popover

- **WHEN** the user clicks the human-queue chip
- **THEN** a popover SHALL appear anchored below the chip
- **AND** the popover SHALL list each waiting issue with its title, its description, and the actions "Answer", "Close without answering" and "View issue"

#### Scenario: User closes the popover

- **WHEN** the user clicks outside the popover or presses Escape
- **THEN** the popover SHALL close
- **AND** an unsent answer SHALL still be there when it is opened again

#### Scenario: User responds to a decision item

- **WHEN** the user types an answer and presses Enter or "Send and close issue"
- **THEN** `bd human respond <id> --response=<text>` SHALL be invoked
- **AND** the answer SHALL stay on screen until the command succeeds
- **AND** the issue SHALL then leave the list and the chip count SHALL drop

#### Scenario: Sending an answer fails

- **WHEN** `bd human respond` fails
- **THEN** the issue SHALL stay in the list with the typed text, the error and a way to try again
- **AND** if the popover was closed in the meantime, a message SHALL name the issue and the error

#### Scenario: User dismisses a decision item

- **WHEN** the user clicks "Close without answering"
- **THEN** the system SHALL ask for confirmation
- **AND** `bd human dismiss <id>` SHALL be invoked only after the user confirms

#### Scenario: Issue is closed somewhere else while the user is answering

- **WHEN** an issue with an unsent answer no longer waits for a decision
- **THEN** the popover SHALL say so and SHALL keep showing the unsent text until the user discards it

#### Scenario: User views the associated issue

- **WHEN** the user clicks "View issue" on an item
- **THEN** the task detail panel SHALL open for that issue ID
- **AND** the popover SHALL close

#### Scenario: Popover is empty after all items are acted upon

- **WHEN** no issue is waiting and no unsent answer is left
- **THEN** the chip and the popover SHALL disappear

## ADDED Requirements

### Requirement: Show wind warnings

The arrivals board SHALL show a warning while the wind speed is above 25 knots.

#### Scenario: Wind picks up

- **WHEN** the measured wind speed rises to 28 knots
- **THEN** the board shows a wind warning with the speed and the time of the measurement

#### Scenario: Provider offline

- **WHEN** the weather provider does not answer
- **THEN** the board keeps the last measurement and shows how old it is

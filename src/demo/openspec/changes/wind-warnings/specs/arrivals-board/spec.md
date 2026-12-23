## ADDED Requirements

### Requirement: Wind warning

The board SHALL show a warning when gusts above 28 knots are expected within three hours.

#### Scenario: Strong gusts

- **WHEN** the forecast has gusts of 34 knots in two hours
- **THEN** the board shows the speed and the time in a banner

#### Scenario: Forecast is old

- **WHEN** the last forecast is older than an hour
- **THEN** the banner says how old it is

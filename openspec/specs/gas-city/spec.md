# gas-city Specification

## Purpose

Explain what Gas City is and show the state of the user's cities. This capability only reads.

## Requirements

### Requirement: Find cities without side effects
BeadSpec+ SHALL find the cities on a computer, and the city that a project belongs to, from files only. The deepest matching rig SHALL win, and every city that lists the project SHALL be reported.

#### Scenario: The project is a rig
- **WHEN** the open project is a rig of a city
- **THEN** the top bar shows "Rig of" and the name of the city.

#### Scenario: The project is a rig of two cities
- **WHEN** two cities list the open project
- **THEN** the view names both and lets the user choose one.

#### Scenario: A folder without city.toml
- **WHEN** a folder has no `city.toml`
- **THEN** no `gc` command runs against it.

### Requirement: Start nothing without consent
BeadSpec+ SHALL NOT start a supervisor, agent or database when it opens or refreshes a Gas City view. When a part of a city that is off needs a database, the view SHALL name what will start and wait for the user. Every `gc` call SHALL turn off usage reporting.

#### Scenario: The city is off
- **WHEN** a user opens the tabs of a city that does not run
- **THEN** the view shows what the files say, and no database starts.

#### Scenario: The user asks for details
- **WHEN** the user chooses to load a part of that city
- **THEN** only that part is read with `gc`, after the view has named the databases this starts.

#### Scenario: The city stops while the view is open
- **WHEN** a running city stops between two refreshes
- **THEN** BeadSpec+ does not read it with `gc`, and consent given before the city ran no longer counts.

### Requirement: Show the live state of a running city
BeadSpec+ SHALL read a running city from the supervisor's HTTP API and fall back to `gc`. The overview SHALL say whether the city runs, who works on which bead, what needs the user, and what is stuck.

#### Scenario: An agent works on a bead
- **WHEN** a session holds a bead in progress
- **THEN** the overview shows the agent with that bead, and the bead opens in its project.

#### Scenario: Only part of the data could be read
- **WHEN** an answer is incomplete
- **THEN** the view says so and shows missing values as unknown, never as zero.

#### Scenario: A list is too long
- **WHEN** a list is longer than its limit
- **THEN** the view shows the first entries and says that there are more.

### Requirement: Refresh gently
BeadSpec+ SHALL refresh a running city about once a minute, and only the parts on screen.

#### Scenario: Another view is open
- **WHEN** the user leaves the Gas City view
- **THEN** the periodic requests stop.

### Requirement: Explain Gas City
BeadSpec+ SHALL explain Gas City in plain words with a diagram and a searchable glossary, and SHALL offer an explanation where a Gas City word appears.

#### Scenario: Gas City is not installed
- **WHEN** no working `gc` is found
- **THEN** the view explains what Gas City is and how to install it.

#### Scenario: A city exists, but gc is missing
- **WHEN** a city is off or on another computer, and no working `gc` is found there
- **THEN** the view says so, shows what the files say, and offers no action that needs `gc`.

#### Scenario: There is no city yet
- **WHEN** `gc` is installed and no city is found
- **THEN** the view shows the commands that create a city and add the open project.

### Requirement: Cities on another computer
BeadSpec+ SHALL show a city on an SSH host from its files and the remote `gc`, and SHALL say which parts only work on that computer.

#### Scenario: An SSH project is a rig
- **WHEN** the open SSH project belongs to a city on its host
- **THEN** the view does not claim that the city runs or is stopped before `gc` was asked there.

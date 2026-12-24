## ADDED Requirements
### Requirement: Complete command catalogue
The app SHALL list every command of the supported `gc` and `openspec` versions with its arguments, flags, risk and how it runs. Generating the catalogue SHALL fail when a command has no reviewed entry.

#### Scenario: A new version adds a command
- **WHEN** the catalogue is generated from a program with a command that has no reviewed entry
- **THEN** generation fails and names the command

#### Scenario: Finding a command
- **WHEN** a user searches the list for a word from a title, a command or a flag
- **THEN** the matching commands are shown with their risk

### Requirement: Checked execution
The app SHALL run only commands and flags from the catalogue. It SHALL show the exact command and ask before running one that changes something, and SHALL treat every value as data.

#### Scenario: A value looks like a flag
- **WHEN** a positional value starts with a hyphen
- **THEN** the app refuses it and runs nothing

#### Scenario: The command changes after the preview
- **WHEN** a confirmation is sent with other arguments than those previewed
- **THEN** nothing runs and a new preview is required

#### Scenario: A flag raises the risk
- **WHEN** a user adds a flag that deletes data to a harmless command
- **THEN** the preview shows the higher risk and asks for confirmation

#### Scenario: The city is off
- **WHEN** a command could start the databases of a city that does not run, or of a city on another computer
- **THEN** the app says so and asks first, also for a command that only reads

#### Scenario: A command only reads files
- **WHEN** a command that was reviewed as reading only files is run for a city that is off
- **THEN** it runs without a question

#### Scenario: Stopping a command
- **WHEN** a user stops a running command
- **THEN** the command and the programs it started end on the computer where they run

### Requirement: Commands that need a terminal
The app SHALL open interactive commands in the user's terminal in the right folder, or offer them for copying when that is not possible. It SHALL NOT pass a secret as an argument.

#### Scenario: Signing in
- **WHEN** a user chooses a sign-in command
- **THEN** it opens in a terminal, and the app does not ask for the secret

### Requirement: Commands for agents
The app SHALL mark commands that only work inside an agent session or a hook and explain why.

#### Scenario: Browsing agent commands
- **WHEN** a user opens a command that only agents use
- **THEN** the app explains its purpose and offers it for copying without a run button

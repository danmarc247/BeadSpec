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

### Requirement: Shared parts of a computer
The app SHALL show the background service, the cities, the sign-ins of hosted services and the usage reports of a computer, also without a city. It SHALL never show or pass on a saved sign-in key.

#### Scenario: Stopping the background service
- **WHEN** a user chooses to stop or uninstall the background service
- **THEN** the app says that the agents of every city end, and asks first

#### Scenario: Creating a city
- **WHEN** a user creates a city in a folder that already has files
- **THEN** the app asks for the folder, the template and the coding tool, shows the command, and keeps the files

### Requirement: Diagnosis of a city that is off
The app SHALL offer the checks of the doctor and the trace also for a city that does not run. It SHALL run the checks only when the user asks, because packs can add scripts to them.

#### Scenario: Opening the doctor
- **WHEN** a user opens the doctor
- **THEN** no check runs until the user chooses one or all of them

#### Scenario: Repairing a problem
- **WHEN** a user chooses to repair what one check found
- **THEN** the app asks first, repairs only that check, and runs it again

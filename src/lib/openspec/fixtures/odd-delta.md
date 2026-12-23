---
owner: me
---
# alpha delta
Intro text.
## added requirements ##
### Requirement: First ###
The system SHALL do this.

It MUST also do that over
two lines.

```md
### Requirement: Not real
#### Scenario: Not real
```

- bullet one
- bullet two

**Priority**: high

#### Scenario: Bare words
Given a thing
WHEN it happens
AND also
THEN good
  with a continuation

#### Edge case
Some prose only.

##### Deeper
more

### Notes heading
stray
## MODIFIED Requirements
### Requirement: Changes
The system SHALL change more.
#### Scenario: S1
- **WHEN** a
- **THEN** b
#### Scenario: Empty

## REMOVED Requirements
### Requirement: Gone
**Reason**: Not needed.
**Migration**: Use First.
- `### Requirement: Bullet gone`
## RENAMED Requirements
- FROM: `### Requirement: Old name`
- TO: `### Requirement: New name`
## ADDED Requirements
### Requirement: Second copy
The system MUST x.
#### Scenario: S
- **GIVEN** g
- **WHEN** a
- **BUT** c
- **THEN** b

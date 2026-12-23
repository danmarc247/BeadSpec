## ADDED Requirements

### Requirement: Rotate the signing key

The system SHALL accept the previous signing key for 24 hours after a rotation.

#### Scenario: Request signed with the previous key

- **WHEN** a partner sends a request with the previous key 2 hours after a rotation
- **THEN** the request is accepted

#### Scenario: Previous key has ended

- **WHEN** a partner sends a request with the previous key 25 hours after a rotation
- **THEN** the request is rejected with status 401

## MODIFIED Requirements

### Requirement: Verify signatures

The system SHALL reject a webhook request unless a current signing key matches its signature. It SHALL record which key matched.

#### Scenario: Wrong signature

- **WHEN** a request arrives with a signature that matches no current key
- **THEN** the system answers with status 401 and does not process the body

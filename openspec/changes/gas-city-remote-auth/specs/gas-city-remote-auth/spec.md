## ADDED Requirements
### Requirement: Confirm remote authentication
The app SHALL obtain credentials or a request-bound grant only after confirmation and SHALL keep secrets out of the web view.
#### Scenario: An operator selects a protected city
- **WHEN** an operator checks status with a credential helper
- **THEN** the app names the endpoint and helper before running it
#### Scenario: The context changes after a preview
- **WHEN** the saved helper or city differs from the preview
- **THEN** the app refuses to connect

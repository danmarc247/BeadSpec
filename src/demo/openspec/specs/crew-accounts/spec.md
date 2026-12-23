# crew-accounts

## Purpose

Signing in for harbor staff, and what each role may do.

## Requirements

### Requirement: Sign in

The system SHALL ask harbor staff for a password and a second factor.

#### Scenario: Known device

- **WHEN** a clerk signs in on a device used within 30 days
- **THEN** the second factor is not asked again

### Requirement: Roles

The system SHALL let only the harbor master change berth fees.

#### Scenario: Clerk tries

- **WHEN** a clerk opens the fee table
- **THEN** it is read-only

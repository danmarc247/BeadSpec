# invoicing

## Purpose

Turns visits into invoices, with the fees that applied on the day of arrival.

## Requirements

### Requirement: Fee of the day

An invoice SHALL use the fees that applied when the vessel arrived.

#### Scenario: Fees rise during a visit

- **WHEN** the fees rise on the second day of a visit
- **THEN** the invoice still uses the old fees

### Requirement: Corrections

The system SHALL correct an invoice with a credit note and MUST NOT change it after it was sent.

#### Scenario: Wrong length

- **WHEN** a clerk corrects the length of a vessel after the invoice was sent
- **THEN** the system creates a credit note and a new invoice

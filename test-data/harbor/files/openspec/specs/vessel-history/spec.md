# vessel-history Specification

## Purpose

Show the earlier visits of a vessel, so clerks can answer questions and settle fees.

## Requirements

### Requirement: Page through visits

The system SHALL return the visits of a vessel in pages of at most 50, newest first.

#### Scenario: More visits than one page

- **WHEN** a vessel has 120 visits and a clerk opens its history
- **THEN** the system shows the newest 50 and loads the next 50 on scroll

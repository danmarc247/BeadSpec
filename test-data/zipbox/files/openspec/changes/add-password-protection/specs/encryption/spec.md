# Encryption

## ADDED Requirements

### Requirement: Pack with a password
`zipbox pack --password` SHALL prompt for a password and encrypt every file entry with AES-256.

#### Scenario: Round-trip with the right password
- **WHEN** a folder is packed with `--password` and unpacked with the same password
- **THEN** every extracted file matches the original byte for byte

### Requirement: Reject a wrong password cleanly
`zipbox unpack` SHALL fail before writing partial output when the password does not match.

#### Scenario: Wrong password supplied
- **WHEN** a user runs `zipbox unpack` with an incorrect password
- **THEN** ZipBox prints a clear error message and writes no files to the destination folder

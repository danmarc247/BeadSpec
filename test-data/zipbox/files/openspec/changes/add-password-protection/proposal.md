# Proposal: Password-protected archives

## Why

People use ZipBox to bundle backups and share folders. Today every archive is readable by anyone who has the `.zip` file.

## What changes

Add a `--password` flag to `zipbox pack` and `zipbox unpack` so entries are encrypted with AES-256 and cannot be extracted without the matching password.

## Out of scope

- Encrypting filenames in the central directory
- Keyfile or GPG support

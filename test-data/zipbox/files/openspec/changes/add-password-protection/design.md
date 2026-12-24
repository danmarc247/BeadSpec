# Design: Password-protected archives

## Encryption format

Each file entry uses standard WinZip AES-256 (AE-2):

1. Generate a random 16-byte salt per entry.
2. Derive the encryption key and 2-byte password verification value with PBKDF2-HMAC-SHA256.
3. Encrypt the deflated bytes in CTR mode and append a 10-byte HMAC-SHA1 authentication code.

## Error handling

Verify the 2-byte password check before opening any output file on disk. If verification fails, print `Wrong password for <archive>` and exit with code 2.

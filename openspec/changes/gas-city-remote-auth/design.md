## Context
Credential and grant helpers belong to the saved client context.

## Decisions
Keep commands, tokens and errors on the desktop side. Permit absolute helper executables with simple arguments and no shell syntax. Bind the confirmation key to the full context. Ask before running a helper. Keep direct verified HTTPS, no proxy, redirects, automatic retries or local fallback.

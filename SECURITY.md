# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| latest  | Yes       |
| older   | No        |

Only the latest released version receives security fixes.

## Reporting a Vulnerability

This fork does not take security reports at the moment, neither as GitHub issues nor as private advisories. Do not send reports about this fork to the original project.

## Scope

These count as security problems of BeadSpec+:
- Remote code execution
- Privilege escalation
- Credential or token exposure
- XSS in the embedded WebView
- Tauri IPC injection

These do not:
- Vulnerabilities in `bd` or Dolt, which are separate projects
- Social engineering
- Denial of service against a local desktop app
- Issues requiring physical access to the machine

# Security Policy

## Supported versions

Security fixes are provided for the latest published Fabula release. This project is currently a reference implementation and has not completed an independent security audit.

| Version | Security support |
|---|---|
| Latest `0.1.x` release | Supported |
| `0.0.x` and prototype releases | Not supported |
| Modified or forked deployments | Maintained by the fork owner |

Please upgrade to the latest release before reporting an issue. If the latest version is affected, include the exact version or commit SHA in your report.

## Reporting a vulnerability

**Do not report exploitable vulnerabilities in public GitHub Issues, Pull Requests, Discussions, or chat groups.**

Use one of these private channels:

1. **GitHub private vulnerability reporting**, if enabled for this repository:
   - Open the repository's **Security** tab.
   - Select **Advisories** or **Report a vulnerability**.
   - Submit the details privately.
2. **Contact the repository owner privately** through the contact information on the maintainer's GitHub profile: https://github.com/wenduapp

If private vulnerability reporting is unavailable, use the maintainer profile to request a private reporting channel. Do not publish the details while waiting for a response.

### What to include

Provide as much of the following as you can:

- affected Fabula version or commit SHA;
- affected component, such as authentication, API, MCP, database policy, or web UI;
- prerequisites and required permissions;
  - whether a Workspace membership or API Key is required;
- reproduction steps or a minimal proof of concept;
- expected and actual behavior;
- security impact, such as cross-Workspace access, privilege escalation, or credential exposure;
- any logs, with credentials and personal data removed;
- whether you believe the issue has been publicly disclosed;
- your name or handle if you want public acknowledgment.

Please use test data and a local or dedicated test deployment. Do not access or modify another user's data.

## Response process

1. The maintainer acknowledges the report and asks for missing information if needed.
2. The maintainer attempts to reproduce and assess the impact.
3. A fix or mitigation is prepared and tested where applicable.
4. The maintainer coordinates disclosure with the reporter.
5. A patched release or security advisory is published when appropriate.

Response times depend on maintainer availability and issue complexity. This project does not currently provide a guaranteed response SLA, bug bounty, or paid security support.

## Security update channels

Watch the repository for security advisories and release notifications. Security-relevant fixes may also appear in:

- GitHub Security Advisories;
- GitHub Releases;
- the repository's commit history and CHANGELOG.

## In scope

Fabula's intended security boundaries include:

- authentication and session handling;
- Workspace membership and role enforcement;
- API Key creation, storage, scope checks, and revocation;
- PostgreSQL Row Level Security policies and `SECURITY DEFINER` functions;
- cross-Workspace data access or object reference attacks;
- State operation validation and prototype-pollution risks;
- Memory, Event, and Evidence integrity;
- audit and usage record integrity;
- MCP authentication and tool authorization;
- static file serving and browser security headers;
- accidental disclosure of credentials or personal data.

## Out of scope

The following are generally not treated as vulnerabilities in Fabula itself:

- issues in a separately maintained fork or modified deployment;
- vulnerabilities in Node.js, Supabase, a reverse proxy, or other upstream infrastructure without a Fabula-specific exploit path;
- missing rate limits or production hardening in a self-hosted test deployment, unless they violate a documented guarantee;
- self-XSS or attacks requiring the victim to paste malicious code into developer tools;
- social engineering, physical attacks, or lost user devices;
- spam, content abuse, or resource consumption without a security boundary bypass;
- theoretical risks without a reproducible impact;
- requests to disclose another user's data without authorization.

If you are unsure whether an issue is in scope, report it privately.

## Safe testing rules

- Test only against your own local or dedicated instance.
- Do not run automated scanners against shared or production deployments.
- Do not exploit an issue beyond what is necessary to demonstrate it.
- Do not retain, publish, or share accessed data.
- Do not test denial-of-service attacks against shared infrastructure.
- Stop and report if you encounter real user data.

## Credential handling

Never include real API Keys, session cookies, database passwords, Supabase service-role keys, or private keys in a report. If a credential is exposed, revoke it immediately and notify the maintainer privately.

## Scope limitation

This policy describes how to report and handle security issues. It is not a warranty that Fabula is free of vulnerabilities. Deployers remain responsible for authentication policy, network security, backups, monitoring, dependency updates, and compliance requirements.

# Security Policy

## Supported Versions

Security fixes are provided for the latest release and the current `master` branch. The `latest` container image is rebuilt from `master`; pin a release tag when you need a stable deployment.

## Reporting a Vulnerability

Please report security issues privately. Do not open a public issue, discussion, or pull request that describes an unpatched vulnerability.

Preferred method: use GitHub private vulnerability reporting on the [repository Security tab](https://github.com/sureshbabudj/sibita/security) (**Security → Report a vulnerability**). If private reporting is unavailable, contact a maintainer privately through GitHub.

Include as much of the following as you can:

- Affected version, commit, or container tag
- Deployment mode (Docker, native, reverse proxy setup)
- A clear description of the issue and its impact
- Reproduction steps or a minimal proof of concept
- Whether the issue is already public or has been observed in the wild

Please avoid accessing other users' data, disrupting a live deployment, or publishing details before a fix is available.

## What to Expect

We aim to acknowledge reports within a few business days, investigate in good faith, and coordinate disclosure with the reporter once a fix or mitigation is ready. Response and fix timing depend on severity and maintainer availability; this is a volunteer-maintained project without a formal SLA.

## In Scope

Examples of issues we want to hear about:

- Authentication, session, password reset, or invitation token flaws
- Authorization bypasses, including cross-project access or role escalation
- SQL injection, stored/reflected XSS, CSRF, or request-origin checks that can be bypassed
- SSRF or unsafe outbound integration handling
- Exposure of secrets, session cookies, or sensitive data in logs, responses, or audit events
- Vulnerabilities in the container image, build pipeline, or bundled dependencies

Out of scope includes volumetric denial-of-service without a specific flaw, reports requiring a compromised admin account or physical access, social engineering, and missing hardening headers with no demonstrated impact.

## Safe Harbor

We will not pursue legal action or ask platforms to action accounts for good-faith research that follows this policy, avoids privacy violations and service disruption, and gives us reasonable time to remediate before public disclosure.

## Operational Security Notes

Deployment security guidance, including reverse proxy, cookie, origin, and secret-handling requirements, is documented in [Security and Audit](./docs/04-operations/01-security-and-audit.md) and [Deployment](./docs/04-operations/02-deployment.md). Repository: https://github.com/sureshbabudj/sibita

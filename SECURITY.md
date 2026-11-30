# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

Report them privately through GitHub: go to the repository's **Security** tab and choose **Report a vulnerability**. You should get a reply within a week.

## Scope

TraceCanvas runs a local web server and executes the tests of projects you open in it. Issues of particular interest:

- Other websites or local processes being able to reach or drive the local server.
- Ways to execute code in a workspace that has not been trusted.
- Secrets leaking into recorded traces despite redaction.

Redaction is best-effort, so traces should always be treated as sensitive. Missing a secret format is a bug, not a vulnerability.

## Supported versions

Only the latest release on `main` receives fixes.

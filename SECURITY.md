# Security policy

## Supported versions

Security fixes target the latest stable published version of `@centquery/mcp`. Upgrade to the latest version before reporting a previously fixed issue.

## Report a vulnerability

Please email founders@centquery.dev with the affected version, a minimal reproducible example, potential impact and any relevant sanitized logs. Do not send wallet keys, access tokens, personal data or private datasets. Please do not publish an exploit or open a public issue containing sensitive details before coordinated disclosure. We will review reports and coordinate remediation and disclosure with reporters.

## Scope

This package is a read-only MCP discovery client. It makes bounded HTTPS GET requests to fixed CentQuery endpoints and does not sign, execute payments or store buyer credentials. Report violations of these boundaries, supply-chain issues, unsafe input/output handling and protocol vulnerabilities. Upstream dataset descriptions and responses remain untrusted data; technical checks are not certification of third-party dataset accuracy or rights.

## Release integrity

The release workflow stages a tested package from the public repository using npm trusted publishing (OIDC). A maintainer reviews and approves the staged release with npm 2FA. Verify provenance and package integrity on npm when available. Older releases published before this workflow do not have that provenance.

# carry-preview project instructions

## Scope

- Keep the project focused on real-device localhost preview and annotation handoff. Do not grow the MVP with unrelated features.
- Keep the package independently buildable, testable, and publishable from this repository.

## Development

- Use npm and Node.js ^22.18.0, ^24.11.0 or >=26.0.0 for development. Keep the installed package compatible with Node.js 20.18.1.
- Run npm run typecheck to check TypeScript.
- Run npm run build to produce the publishable dist output.
- Run npm test after the build to run unit, integration, and subprocess tests.
- Run npm run test:package to verify a clean installation. Add -- --browser to exercise it in Chromium and WebKit.
- Run npm pack --dry-run to check the published file set.

## Runtime data

- User feedback and run state live only in .carry-preview/ under the target project; never include them in source control or package artifacts.
- State replacement must be atomic. Event appends must not overwrite records written by the concurrently running CLI and MCP processes.

## Release

- Do not publish a package or create a GitHub release without explicit authorization.
- Keep package metadata, README installation examples, and the lockfile synchronized.

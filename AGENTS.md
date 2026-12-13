# carry-preview project instructions

## Scope

- Keep the project focused on real-device localhost preview and annotation handoff. Do not grow the MVP with unrelated features.
- Keep the package independently buildable, testable, and publishable from this repository.

## Development

- Use Node.js 20.18.1 or later and npm.
- Run npm run typecheck to check TypeScript.
- Run npm test to run unit, integration, and subprocess tests.
- Run npm run build to produce the publishable dist output.
- Run npm pack --dry-run to check the published file set.

## Runtime data

- User feedback and run state live only in .carry-preview/ under the target project; never include them in source control or package artifacts.
- State replacement must be atomic. Event appends must not overwrite records written by the concurrently running CLI and MCP processes.

## Release

- Do not publish a package or create a GitHub release without explicit authorization.
- Keep package metadata, README installation examples, and the lockfile synchronized.

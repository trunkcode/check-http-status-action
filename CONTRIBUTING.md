# Contributing

Thanks for helping out! Bug reports, ideas and pull requests are all welcome. Please follow
the [code of conduct](CODE_OF_CONDUCT.md).

## Development

Install the dependencies, and build the bundle in `dist/` the action runs from:

```bash
npm ci
npm run build
```

`dist/` isn't committed; the release workflow builds it into each version tag.

To run the action locally, pass inputs as `INPUT_<NAME>` environment variables:

```bash
env INPUT_URLS=https://example.com/ node index.js
```

## Pull requests

- Keep each pull request to one change.
- Update `action.yml` and the README when inputs or outputs change, and add a line to
  `CHANGELOG.md`.
- CI builds `dist/` and runs the action; it must pass before merging.
- Commits to `main` must be signed.

## Style

Follow the [writing conventions](https://github.com/trunkcode/brand-kit/blob/main/docs/writing.md).

## Releasing

1. Open a release PR that bumps `version` in `package.json` and adds the `CHANGELOG.md` entry.
2. After it's merged, run the **Release** workflow from the Actions tab. It builds `dist/`, tags `vX.Y.Z` and drafts the release.
3. Open the draft, tick **Publish this Action to the GitHub Marketplace** and publish it. Publishing moves the major tag (`v2`).

## Security

Please report vulnerabilities privately; see [SECURITY.md](SECURITY.md).

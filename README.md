![Check HTTP Status action](https://raw.githubusercontent.com/trunkcode/check-http-status-action/main/.github/assets/banner.png)

Crawl a website or check a list of URLs for HTTP status codes, redirects and broken links in GitHub Actions.

[![Release][release-image]][release-url]
[![CI][ci-image]][ci-url]
[![License][license-image]][license-url]

Every broken link and redirect lists **the pages it was found on**. Powered by [check-http-status](https://github.com/trunkcode/check-http-status).

**[Live demo report →](https://trunkcode.github.io/check-http-status/)**

## Features

- **Crawl a website** or check a list of URLs and sitemaps.
- **Deploy previews:** checks the Netlify, Vercel, Heroku or Render preview URL automatically.
- **Job summary** of the issues on every run, and `fail` to block a PR on broken links.
- **Choose what fails:** broken links, redirects or status codes, with a threshold and an ignore list.
- **Baseline:** fail only on links that broke since the last run on `main`.
- **Reports:** Excel, CSV, JSON or an interactive HTML report, with H1, meta description and image alt text, uploaded as a workflow artifact.

## Installation

Add a step to any workflow; there's nothing to install. The action is listed on the [GitHub Marketplace][marketplace-url].

```yml
- uses: trunkcode/check-http-status-action@v2
  with:
    crawl: https://www.example.com/
```

## Usage

### Inputs

One of `crawl`, `sitemap`, `urls` or `base-url` is required. Lists accept one value per line, commas or a JSON array.

| Input | Description |
| --- | --- |
| `base-url` | Base URL for `/paths`. Crawled when no other URL is given. Default: the deployment URL. |
| `wait` | Seconds to wait for `base-url` to be ready. Default `120` for deployments, else `0`. |
| `crawl` | Website URL(s) to crawl. |
| `sitemap` | Sitemap URL(s) to fetch URLs from. |
| `urls` | URLs to check without crawling. |
| `include` | Only crawl matching URLs (text, `*` or `/regex/`). |
| `exclude` | Don't crawl matching URLs (still checked). |
| `skip200` | Skip `200` OK URLs in the output. |
| `fail` | Fail when failing URLs are found (see `fail-on`). |
| `fail-on` | What fails: `broken`, `redirect`, `error`, `blocked`, status codes (`404`) or classes (`5xx`). Default `broken`. |
| `max-broken` | Failing URLs allowed before the run fails. Default `0`. |
| `ignore` | URLs that never fail the run (text, `*` or `/regex/`). They're still reported. |
| `ignore-file` | File of `ignore` patterns, one per line. Lines starting with `#` are comments. |
| `baseline` | JSON report of an earlier run. URLs that failed there aren't counted. |
| `export` | Report file(s): `.xlsx`, `.csv`, `.json` or `.html`. |
| `artifact` | Upload the `export` reports as a workflow artifact with this name. |
| `config` | Path to a [config file](https://github.com/trunkcode/check-http-status#config-file). |
| `max-pages` | Max pages to crawl. Default `5000`. |
| `max-depth` | Max link depth. Default unlimited. |
| `max-redirects` | Max redirects to follow. Default `10`. |
| `check-external` | Check external links. Default `true`. |
| `check-assets` | Check images, scripts and CSS. Default `false`. |
| `subdomains` | Treat subdomains as internal. Default `false`. |
| `ignore-query` | Ignore query strings. Default `false`. |
| `respect-robots` | Honour robots.txt. Default `false`. |
| `concurrency` | Parallel requests. Default `10`. |
| `delay` | Delay between requests (ms). Default `0`. |
| `retries` | Retries for failed requests. Default `2`. |
| `timeout` | Request timeout (ms). Default `15000`. |
| `user-agent` | User-Agent header. |
| `headers` | Request headers, one `Name: value` per line. Sent to every URL checked. |
| `auth` | Basic auth as `user:password`. Only sent to the checked site. |

### Outputs

| Output | Description |
| --- | --- |
| `checked` | URLs checked. |
| `issues` | URLs with issues. |
| `broken` | Broken URLs. |
| `failures` | URLs that fail the run, after `fail-on`, `ignore` and `baseline`. |
| `reports` | Report files written. |
| `artifact-url` | Link to the uploaded artifact. |

### Crawl a website

```yml
- uses: trunkcode/check-http-status-action@v2
  with:
    crawl: https://www.trunkcode.com/
    sitemap: https://www.trunkcode.com/sitemap_index.xml
    exclude: |
      /wp-admin
      /tag/*
    skip200: true
    fail: true
    export: |
      reports/link-report.xlsx
      reports/link-report.html
    artifact: link-report
```

`artifact` uploads the reports as a workflow artifact, linked from the job summary, even when the run fails.

### Deploy previews

On `deployment_status`, the preview URL from Netlify, Vercel, Heroku review apps, Render, etc. is used automatically. The action waits for it to be ready and skips deployments that are not successful.

```yml
on: deployment_status

jobs:
  links:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - uses: trunkcode/check-http-status-action@v2
        with:
          fail: true
          sitemap: /sitemap.xml # optional, relative to the preview URL
```

Or pass the URL from a deploy step:

```yml
- id: netlify
  uses: nwtgck/actions-netlify@v3
  # ...
- uses: trunkcode/check-http-status-action@v2
  with:
    base-url: ${{ steps.netlify.outputs.deploy-url }}
    wait: 60
    fail: true
```

For protected previews, use `auth` (Netlify password protection) or `headers` (e.g. `x-vercel-protection-bypass: ${{ secrets.VERCEL_BYPASS }}`).

### Check a list of URLs

```yml
- uses: trunkcode/check-http-status-action@v2
  with:
    skip200: true
    urls: |
      http://trunkcode.com/
      https://example.com/
      https://www.trunkcode.com/
      https://www.trunkcode.com/test/
```

### Use a config file

```yml
- uses: actions/checkout@v7
- uses: trunkcode/check-http-status-action@v2
  with:
    config: check-http-status.config.json
```

### Choose what fails

```yml
- uses: trunkcode/check-http-status-action@v2
  with:
    crawl: https://www.example.com/
    fail: true
    fail-on: |
      broken
      redirect
    max-broken: 5
    ignore-file: .github/link-ignore.txt
```

`ignore-file` lists URLs that are known to be flaky, such as sites that rate-limit checkers:

```text
# Rate-limited
https://www.linkedin.com/*
/^https:\/\/twitter\.com\//
```

### Fail only on new broken links

On a site that already has broken links, compare each run with the last report from `main`. Only links that broke since then fail the run. Internal URLs are compared by path, so a deploy preview can be compared with production.

```yml
- uses: actions/cache/restore@v6
  with:
    path: link-baseline.json
    key: link-baseline-${{ github.sha }}
    restore-keys: link-baseline-

- uses: trunkcode/check-http-status-action@v2
  with:
    crawl: https://www.example.com/
    export: link-report.json
    baseline: link-baseline.json
    fail: true

- if: always() && github.ref == 'refs/heads/main'
  run: cp link-report.json link-baseline.json

- if: always() && github.ref == 'refs/heads/main'
  uses: actions/cache/save@v6
  with:
    path: link-baseline.json
    key: link-baseline-${{ github.sha }}
```

The first run has no baseline yet, so every failure counts.

### Use the outputs

```yml
- id: links
  uses: trunkcode/check-http-status-action@v2
  with:
    crawl: https://www.example.com/
- run: echo "${{ steps.links.outputs.broken }} broken, ${{ steps.links.outputs.failures }} failing, of ${{ steps.links.outputs.checked }}"
```

## Upgrading from v1

- v1 inputs still work, including JSON arrays.
- `sitemap` and `urls` can now be used together.
- Runs on Node.js 24.

See the [changelog](CHANGELOG.md) for all changes.

## Development

The action is bundled into `dist/` with `@vercel/ncc`. `dist/` isn't committed: the release workflow builds it into each version tag. To run the action locally, pass inputs as `INPUT_<NAME>` environment variables:

```bash
npm ci
env INPUT_URLS=https://example.com/ node index.js
```

Bug reports and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). Please report security problems privately ([SECURITY.md](SECURITY.md)).

## Author

[TrunkCode](https://www.trunkcode.com/)

## License

[MIT](LICENSE)

[release-image]: https://img.shields.io/github/v/release/trunkcode/check-http-status-action
[release-url]: https://github.com/trunkcode/check-http-status-action/releases
[marketplace-url]: https://github.com/marketplace/actions/check-http-status
[ci-image]: https://github.com/trunkcode/check-http-status-action/actions/workflows/ci.yml/badge.svg
[ci-url]: https://github.com/trunkcode/check-http-status-action/actions/workflows/ci.yml
[license-image]: https://img.shields.io/github/license/trunkcode/check-http-status-action
[license-url]: https://github.com/trunkcode/check-http-status-action/blob/main/LICENSE

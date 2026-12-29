# check-http-status-action changelog

## Unreleased

### New

- `fail-on` chooses what fails the run: broken links, redirects, status codes or classes such as `5xx`
- `max-broken` allows a number of failing URLs before the run fails
- `ignore` and `ignore-file` list URLs that never fail the run
- `baseline` compares with an earlier JSON report, so only new failures count
- `failures` output, and a Failures table in the job summary
- `artifact` uploads the reports as a workflow artifact, with an `artifact-url` output and a link in the job summary

### Changed

- The action is bundled into `dist/`, so the repository no longer includes `node_modules`
- check-http-status 2.3.0

### Fixed

- Security: `parse5` 8, `css-what` 8 and `unzipper` 0.12 are forced (via `cheerio` and `exceljs`), and `undici` is updated

## 2.1.1 - Oct 20, 2026

### Fixed

- check-http-status 2.2.1: HTML report colour contrast meets WCAG AA in light and dark mode

## 2.1.0 - Oct 20, 2026

### Changed

- check-http-status 2.2.0: reports include H1, meta description and image alt text
- `max-pages` now defaults to 5000 instead of 1000

### Fixed

- Security: `uuid` is forced to 11.1.1 or newer (via `exceljs`)

## 2.0.0 - Oct 2, 2026

### New

- Crawl a website (`crawl`), with `include` / `exclude` rules
- Deploy previews: `deployment_status` events, `base-url` and `wait`
- `fail`, `export`, `config`, `auth`, `headers` and crawl/request inputs
- `checked`, `issues`, `broken` and `reports` outputs
- Job summary of the issues found

### Changed

- Runs on Node.js 24
- `sitemap` and `urls` can be used together

## 1.0.0 - May 21, 2021

- First release

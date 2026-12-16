import fs from 'fs';
import path from 'path';
import { DefaultArtifactClient } from '@actions/artifact';
import * as core from '@actions/core';
import checkHttpStatus from 'check-http-status';

const EXPORT_FORMATS = ['xlsx', 'csv', 'json', 'html'];
const BROKEN_CATEGORIES = ['Not Found', 'Client Error', 'Server Error', 'Error'];
const ISSUE_CATEGORIES = ['Redirect', ...BROKEN_CATEGORIES];
const SUMMARY_ROWS = 100;
const DEPLOYMENT_WAIT = 120;
const FAIL_ON_CATEGORIES = {
  'blocked': ['Blocked'],
  'broken': BROKEN_CATEGORIES,
  'error': ['Error'],
  'redirect': ['Redirect']
};

// JSON array, or one value per line / comma separated.
function getList(name) {
  const value = core.getInput(name).trim();
  if (!value) {
    return [];
  }

  if (value.startsWith('[')) {
    return JSON.parse(value).map((item) => String(item).trim()).filter(Boolean);
  }

  return value.split(/[\r\n,]+/).map((item) => item.trim()).filter(Boolean);
}

function getBoolean(name) {
  return core.getInput(name) ? core.getBooleanInput(name) : undefined;
}

function getNumber(name) {
  const value = core.getInput(name);
  if (!value) {
    return undefined;
  }

  const number = Number(value);
  if (Number.isNaN(number)) {
    throw new Error(`Input "${name}" must be a number.`);
  }

  return number;
}

// URL from a `deployment_status` event (Netlify, Vercel, Heroku, Render…).
function getDeployment() {
  if (process.env.GITHUB_EVENT_NAME !== 'deployment_status' || !process.env.GITHUB_EVENT_PATH) {
    return null;
  }

  const { deployment_status: status } = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  return { 'state': status.state, 'url': status.environment_url || status.target_url || '' };
}

function getHeaders() {
  const headers = {};
  for (const line of core.getInput('headers').split(/\r?\n/).filter((item) => item.trim())) {
    const index = line.indexOf(':');
    if (index < 1) {
      throw new Error(`Invalid header "${line}". Use "Name: value".`);
    }

    const value = line.slice(index + 1).trim();
    core.setSecret(value);
    headers[line.slice(0, index).trim()] = value;
  }

  return headers;
}

function getAuth() {
  const value = core.getInput('auth');
  if (!value) {
    return undefined;
  }

  core.setSecret(value);
  const index = value.indexOf(':');
  return index < 0 ? { 'username': value } : { 'username': value.slice(0, index), 'password': value.slice(index + 1) };
}

// Wait until the preview responds without a 404 or 5xx.
async function waitFor(url, seconds, headers) {
  const end = Date.now() + seconds * 1000;
  let last = '';
  while (Date.now() < end) {
    try {
      const response = await fetch(url, { headers, 'signal': AbortSignal.timeout(15000) });
      if (response.status !== 404 && response.status < 500) {
        return;
      }

      last = `HTTP ${response.status}`;
    } catch (error) {
      last = error.message;
    }

    core.info(`Waiting for ${url} (${last})…`);
    await new Promise((resolve) => setTimeout(resolve, 10000));
  }

  throw new Error(`${url} was not ready after ${seconds}s (${last}).`);
}

function getExports() {
  return getList('export').map((file) => {
    const format = path.extname(file).slice(1).toLowerCase();
    if (!EXPORT_FORMATS.includes(format)) {
      throw new Error(`Unsupported report format: ${file}`);
    }

    fs.mkdirSync(path.dirname(path.resolve(file)), { 'recursive': true });
    return { file, format };
  });
}

// Same rules as include/exclude: "/regex/flags", "*" wildcard or a substring.
function compilePatterns(rules) {
  return rules.map((rule) => {
    const regex = rule.match(/^\/(.+)\/([imsuy]*)$/);
    if (regex) {
      return new RegExp(regex[1], regex[2]);
    }

    if (rule.includes('*')) {
      return new RegExp(rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*'), 'i');
    }

    return { 'test': (url) => url.toLowerCase().includes(rule.toLowerCase()) };
  });
}

function getIgnored() {
  const rules = getList('ignore');
  const file = core.getInput('ignore-file');
  if (file) {
    if (!fs.existsSync(file)) {
      throw new Error(`ignore-file "${file}" not found.`);
    }

    rules.push(...fs.readFileSync(file, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#')));
  }

  const patterns = compilePatterns(rules);
  return (url) => patterns.some((pattern) => pattern.test(url));
}

// Which results fail the run: categories, status codes (404) or classes (5xx).
function getFailOn() {
  const values = getList('fail-on').map((value) => value.toLowerCase());
  const matchers = (values.length ? values : ['broken']).map((value) => {
    if (FAIL_ON_CATEGORIES[value]) {
      return (result) => FAIL_ON_CATEGORIES[value].includes(result.category);
    } else if (/^[1-5]\d\d$/.test(value)) {
      return (result) => result.status === Number(value);
    } else if (/^[1-5]xx$/.test(value)) {
      return (result) => result.status !== null && Math.floor(result.status / 100) === Number(value[0]);
    }

    throw new Error(`Unsupported fail-on value "${value}". Use ${Object.keys(FAIL_ON_CATEGORIES).join(', ')}, a status code such as 404 or a class such as 5xx.`);
  });

  return (result) => matchers.some((matcher) => matcher(result));
}

// Internal URLs are compared by path, so a preview can be compared with production.
function baselineKey(result) {
  if (result.type !== 'internal') {
    return result.url;
  }

  try {
    const url = new URL(result.url);
    return url.pathname + url.search;
  } catch {
    return result.url;
  }
}

function loadBaseline(file) {
  if (!file) {
    return null;
  } else if (!fs.existsSync(file)) {
    core.warning(`Baseline "${file}" not found, so every failure counts.`);
    return null;
  }

  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(report.results)) {
    throw new Error(`Baseline "${file}" is not a check-http-status JSON report.`);
  }

  return report.results;
}

// Read before crawling, so bad inputs fail fast.
function getFailureRules() {
  const failOn = getFailOn();
  const isIgnored = getIgnored();
  return {
    'baseline': loadBaseline(core.getInput('baseline')),
    'fails': (result) => failOn(result) && !isIgnored(result.url),
    'maxBroken': getNumber('max-broken') ?? 0
  };
}

function getFailures(report, rules) {
  const failing = report.results.filter(rules.fails);
  if (!rules.baseline) {
    return { 'failures': failing, 'known': 0 };
  }

  const known = new Set(rules.baseline.filter(rules.fails).map(baselineKey));
  const failures = failing.filter((result) => !known.has(baselineKey(result)));
  return { failures, 'known': failing.length - failures.length };
}

function buildConfig(baseUrl) {
  const configFile = core.getInput('config') || checkHttpStatus.findConfig();
  const config = configFile ? checkHttpStatus.loadConfig(configFile) : {};
  // `/path` is relative to `base-url`.
  const resolve = (url) => {
    if (!url.startsWith('/')) {
      return url;
    } else if (!baseUrl) {
      throw new Error(`"${url}" needs base-url.`);
    }

    return new URL(url, baseUrl).href;
  };

  const lists = {
    'crawl': getList('crawl').map(resolve),
    'exclude': getList('exclude'),
    'include': getList('include'),
    'sitemaps': getList('sitemap').map(resolve),
    'urls': getList('urls').map(resolve)
  };
  for (const [key, value] of Object.entries(lists)) {
    if (value.length) {
      config[key] = value;
    }
  }

  if (baseUrl && ![].concat(config.crawl || [], config.urls || [], config.sitemaps || []).length) {
    config.crawl = [baseUrl];
  }

  const values = {
    'checkAssets': getBoolean('check-assets'),
    'checkExternal': getBoolean('check-external'),
    'concurrency': getNumber('concurrency'),
    'delay': getNumber('delay'),
    'fail': getBoolean('fail'),
    'ignoreQuery': getBoolean('ignore-query'),
    'maxDepth': getNumber('max-depth'),
    'maxPages': getNumber('max-pages'),
    'maxRedirects': getNumber('max-redirects'),
    'respectRobots': getBoolean('respect-robots'),
    'retries': getNumber('retries'),
    'skip200': getBoolean('skip200'),
    'subdomains': getBoolean('subdomains'),
    'userAgent': core.getInput('user-agent') || undefined
  };
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) {
      config[key] = value;
    }
  }

  const auth = getAuth();
  const timeout = getNumber('timeout');
  config.options = { ...config.options, 'headers': { ...config.options?.headers, ...getHeaders() } };
  if (auth) {
    config.options.auth = auth;
  }

  if (timeout !== undefined) {
    config.options.timeout = timeout;
  }

  const exports = getExports();
  if (exports.length) {
    config.export = exports;
  }

  if (![].concat(config.crawl || [], config.urls || [], config.sitemaps || []).length) {
    throw new Error('One of crawl, sitemap or urls is required.');
  }

  return config;
}

// Uploads the exported reports as one workflow artifact.
async function uploadReports(name, files) {
  if (!files.length) {
    core.warning('artifact needs export: no reports to upload.');
    return '';
  }

  const paths = files.map((file) => path.resolve(file));
  let root = path.dirname(paths[0]);
  while (!paths.every((file) => file.startsWith(root + path.sep))) {
    root = path.dirname(root);
  }

  const { id } = await new DefaultArtifactClient().uploadArtifact(name, paths, root);
  const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId, GITHUB_SERVER_URL: server = 'https://github.com' } = process.env;
  return repo && runId ? `${server}/${repo}/actions/runs/${runId}/artifacts/${id}` : '';
}

function resultRows(results) {
  return results.slice(0, SUMMARY_ROWS).map((result) => [
    result.url,
    String(result.status ?? (result.error || '-')),
    result.category,
    result.redirectTo || '-',
    result.foundOn.slice(0, 3).map((found) => found.page).join('<br>') || '-'
  ]);
}

function addResultsTable(heading, results, noun) {
  if (!results.length) {
    return;
  }

  core.summary.addHeading(heading, 3).addTable([
    ['URL', 'Status', 'Category', 'Redirects to', 'Found on'].map((data) => ({ data, 'header': true })),
    ...resultRows(results)
  ]);

  if (results.length > SUMMARY_ROWS) {
    core.summary.addRaw(`First ${SUMMARY_ROWS} of ${results.length} ${noun} shown.`, true);
  }
}

async function writeSummary(report, broken, { failures, known }, artifactUrl) {
  const { summary, results } = report;
  const issues = results.filter((result) => ISSUE_CATEGORIES.includes(result.category));

  core.summary
    .addHeading('Check HTTP Status')
    .addTable([
      ['Checked', 'Issues', 'Broken', 'Failures'].map((data) => ({ data, 'header': true })),
      [String(summary.checked), String(summary.issues), String(broken), String(failures.length)]
    ]);

  if (known) {
    core.summary.addRaw(`${known} failure(s) already in the baseline were not counted.`, true);
  }

  if (artifactUrl) {
    core.summary.addLink('Download the reports', artifactUrl);
  }

  addResultsTable('Failures', failures, 'failures');
  addResultsTable('All issues', issues, 'issues');
  await core.summary.write();
}

async function run() {
  const deployment = getDeployment();
  if (deployment && deployment.state !== 'success') {
    core.info(`Deployment is "${deployment.state}", skipping.`);
    return;
  }

  const baseUrl = core.getInput('base-url') || deployment?.url || '';
  const config = buildConfig(baseUrl);
  const rules = getFailureRules();
  const artifact = core.getInput('artifact');
  const wait = getNumber('wait') ?? (deployment?.url ? DEPLOYMENT_WAIT : 0);
  if (baseUrl && wait > 0) {
    await waitFor(baseUrl, wait, config.options.headers);
  }

  const failOnBroken = !!config.fail;
  delete config.fail;

  const report = await checkHttpStatus(config);
  const counts = report.summary.counts;
  const broken = BROKEN_CATEGORIES.reduce((total, category) => total + (counts[category] || 0), 0);
  const failed = getFailures(report, rules);

  core.setOutput('checked', report.summary.checked);
  core.setOutput('issues', report.summary.issues);
  core.setOutput('broken', broken);
  core.setOutput('failures', failed.failures.length);
  const reports = (config.export || []).map((entry) => entry.file);
  core.setOutput('reports', reports.join('\n'));

  let artifactUrl = '';
  let artifactError = '';
  if (artifact) {
    try {
      artifactUrl = await uploadReports(artifact, reports);
    } catch (error) {
      artifactError = `Couldn't upload the reports: ${error.message}`;
    }
  }

  core.setOutput('artifact-url', artifactUrl);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await writeSummary(report, broken, failed, artifactUrl);
  }

  const errors = [report.uploadError, artifactError];
  if (failOnBroken && failed.failures.length > rules.maxBroken) {
    const allowed = rules.maxBroken ? ` (max-broken: ${rules.maxBroken})` : '';
    errors.push(`${failed.failures.length} failing URL(s) found${allowed}.`);
  }

  if (errors.some(Boolean)) {
    core.setFailed(errors.filter(Boolean).join(' '));
  }
}

run().catch((error) => core.setFailed(error.message));

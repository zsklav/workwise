// Run through `python -m scripts.performance.run --engine k6` for fixture isolation.
import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const config = JSON.parse(__ENV.WORKWISE_K6_CONFIG);
const workload = config.workload;
if (!Number.isInteger(config.requests) || config.requests < 1 || config.requests > 10000 ||
    !Number.isInteger(config.clients) || config.clients < 1 || config.clients > 32) {
  throw new Error('Invalid bounded workload configuration');
}

const failures = new Counter('workwise_failures');
const invalidResponses = new Counter('workwise_invalid_responses');
const transportErrors = new Counter('workwise_transport_errors');
const latency = new Trend('workwise_latency', true);
const knownStatuses = [0, 200, 201, 400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504];
const statuses = {};
for (const status of [...knownStatuses, 'other']) {
  statuses[status] = new Counter(`workwise_status_${status}`);
}

export const options = {
  scenarios: {
    workload: {
      executor: 'shared-iterations',
      vus: Math.min(config.clients, config.requests),
      iterations: config.requests,
      maxDuration: '10m',
      gracefulStop: '15s',
    },
  },
  thresholds: {
    checks: ['rate==1'],
    workwise_failures: ['count==0'],
    http_reqs: [`count==${config.requests}`],
  },
  summaryTrendStats: ['p(50)', 'p(95)', 'p(99)', 'max'],
  systemTags: ['name', 'method', 'status', 'expected_response', 'scenario'],
  maxRedirects: 0,
};

function valid(response) {
  if (response.status !== (workload.method === 'POST' ? 201 : 200)) return false;
  let value = response.json();
  if (workload.feed) {
    if (!value || Array.isArray(value) || value.next_after_id !== null) return false;
    value = value.items;
  }
  if (workload.name === 'job_detail' || workload.method === 'POST') {
    return value && Number.isInteger(value.id) && value.version > 0 &&
      (workload.company_id === null || value.company_id === workload.company_id);
  }
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) return false;
  const ids = value.map(row => row.id);
  if (ids.some((id, index) => !Number.isInteger(id) || (index > 0 && id <= ids[index - 1]))) return false;
  if (workload.expected_ids && JSON.stringify(ids) !== JSON.stringify(workload.expected_ids)) return false;
  return value.every(row =>
    (workload.company_id === null || row.company_id === workload.company_id) &&
    (workload.company_name === null || row.company === workload.company_name));
}

export default function () {
  const headers = { 'Content-Type': 'application/json' };
  if (workload.method === 'POST') headers.Authorization = `Bearer ${__ENV.WORKWISE_K6_TOKEN}`;
  const started = Date.now();
  const response = http.request(workload.method, config.url,
    workload.payload === null ? null : JSON.stringify(workload.payload),
    { headers, timeout: '10s', tags: { name: workload.name } });
  // Wall time around the request includes connection setup; JSON checking follows it.
  latency.add(Date.now() - started);
  let ok = false;
  try { ok = valid(response); } catch (_) { /* malformed JSON is a failed response */ }
  check(response, { 'expected status, ordering and fixture membership': () => ok });
  failures.add(ok ? 0 : 1);
  invalidResponses.add(!ok && response.status !== 0 ? 1 : 0);
  transportErrors.add(response.status === 0 ? 1 : 0);
  statuses[knownStatuses.includes(response.status) ? response.status : 'other'].add(1);
}

export function handleSummary(data) {
  const values = name => data.metrics[name] ? data.metrics[name].values : {};
  const count = name => values(name).count || 0;
  const total = count('http_reqs');
  const failed = count('workwise_failures');
  const seconds = data.state.testRunDurationMs / 1000;
  const times = values('workwise_latency');
  const responseStatuses = {};
  for (const status of [...knownStatuses, 'other']) {
    const n = count(`workwise_status_${status}`);
    if (n) responseStatuses[status === 0 ? 'transport_error' : String(status)] = n;
  }
  const errors = {};
  if (count('workwise_invalid_responses')) errors.UnexpectedResponse = count('workwise_invalid_responses');
  if (count('workwise_transport_errors')) errors.TransportError = count('workwise_transport_errors');
  const report = {
    requests: total, failures: failed, failure_rate: total ? failed / total : 1,
    elapsed_seconds: seconds, requests_per_second: total / seconds,
    successful_requests_per_second: (total - failed) / seconds,
    latency_ms: { p50: times['p(50)'], p95: times['p(95)'], p99: times['p(99)'], max: times.max },
    statuses: responseStatuses, errors,
  };
  // Only aggregates are exported. No URL/query, body, password or token is saved.
  return { [__ENV.WORKWISE_K6_REPORT]: JSON.stringify(report, null, 2) + '\n' };
}

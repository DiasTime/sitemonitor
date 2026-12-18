import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildOutages, tokenMatches } from '../lib/support'
import type { Incident, Monitor, MonitorStatus, StatusFile } from '../lib/types'

const NOW = Date.parse('2026-12-18T04:30:00Z')
const CHECKED = '2026-12-18T04:00:49Z'

const monitor = (id: string, over: Partial<Monitor> = {}): Monitor => ({
  id,
  name: id,
  url: `https://${id}.kz/api/health`,
  enabled: true,
  ...over,
})

const state = (id: string, over: Partial<MonitorStatus> = {}): MonitorStatus => ({
  id,
  status: 'UP',
  statusCode: 200,
  responseTime: 300,
  error: null,
  lastCheck: CHECKED,
  since: '2026-12-01T00:00:00Z',
  totalChecks: 10,
  totalUp: 10,
  uptime24h: 100,
  uptime7d: 100,
  uptime30d: 100,
  avgResponse24h: 300,
  incidents: 0,
  reported: null,
  ...over,
})

const incident = (monitorId: string, startedAt: string, endedAt: string | null): Incident => ({
  id: `${monitorId}-${startedAt}`,
  monitorId,
  startedAt,
  endedAt,
  durationMs: null,
  status: endedAt ? 'resolved' : 'ongoing',
  statusCode: null,
  error: null,
  failedChecks: 1,
})

const statusFile = (monitors: MonitorStatus[], updatedAt = CHECKED): StatusFile => ({
  updatedAt,
  lastCommitAt: updatedAt,
  monitors: Object.fromEntries(monitors.map((entry) => [entry.id, entry])),
})

test('a DOWN complex carries the start of its open incident and the error', () => {
  const result = buildOutages(
    [monitor('qaiyndy-kz', { name: 'Кайынды' })],
    statusFile([
      state('qaiyndy-kz', { status: 'DOWN', error: 'Таймаут соединения', since: '2026-12-15T00:00:00Z' }),
    ]),
    [
      incident('qaiyndy-kz', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'),
      incident('qaiyndy-kz', '2026-12-14T06:45:27Z', null),
    ],
    NOW,
  )
  assert.deepEqual(result, {
    updatedAt: CHECKED,
    stale: false,
    complexes: [
      {
        id: 'qaiyndy-kz',
        name: 'Кайынды',
        url: 'https://qaiyndy-kz.kz/api/health',
        status: 'DOWN',
        since: '2026-12-14T06:45:27Z',
        error: 'Таймаут соединения',
        lastCheck: CHECKED,
        cameras: null,
      },
    ],
  })
})

test('without an open incident, DOWN falls back to when the status changed', () => {
  const [complex] = buildOutages(
    [monitor('a')],
    statusFile([state('a', { status: 'DOWN', since: '2026-12-17T00:00:00Z' })]),
    [incident('a', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z')],
    NOW,
  ).complexes
  assert.equal(complex.since, '2026-12-17T00:00:00Z')
})

test('UP and PAUSED carry no since and no error; paused wins over a DOWN state', () => {
  const { complexes } = buildOutages(
    [monitor('up'), monitor('paused', { enabled: false }), monitor('new')],
    statusFile([state('up', { error: 'old' }), state('paused', { status: 'DOWN', error: 'x' })]),
    [incident('paused', '2026-12-10T00:00:00Z', null)],
    NOW,
  )
  assert.deepEqual(
    complexes.map(({ id, status, since, error, lastCheck }) => ({ id, status, since, error, lastCheck })),
    [
      { id: 'up', status: 'UP', since: null, error: null, lastCheck: CHECKED },
      { id: 'paused', status: 'PAUSED', since: null, error: null, lastCheck: CHECKED },
      { id: 'new', status: 'UP', since: null, error: null, lastCheck: null },
    ],
  )
})

test('stale once the last check is older than two hours, or unknown', () => {
  const at = (updatedAt: string) => buildOutages([], statusFile([], updatedAt), [], NOW).stale
  assert.equal(at('2026-12-18T02:30:00Z'), false)
  assert.equal(at('2026-12-18T02:29:59Z'), true)
  assert.equal(at(''), true)
  assert.equal(at('not a date'), true)
})

test('the url loses query, fragment and credentials; a broken one becomes empty', () => {
  const { complexes } = buildOutages(
    [
      monitor('a', { url: 'https://user:secret@a.kz/login?token=abc#x' }),
      monitor('b', { url: 'not a url' }),
    ],
    statusFile([]),
    [],
    NOW,
  )
  assert.deepEqual(
    complexes.map((complex) => complex.url),
    ['https://a.kz/login', ''],
  )
})

test('token check: only the exact token passes', () => {
  assert.equal(tokenMatches('s3cret-token', 's3cret-token'), true)
  assert.equal(tokenMatches('s3cret-tokem', 's3cret-token'), false)
  assert.equal(tokenMatches('s3cret', 's3cret-token'), false)
  assert.equal(tokenMatches('', 's3cret-token'), false)
})

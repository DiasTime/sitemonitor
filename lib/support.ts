import { createHash, timingSafeEqual } from 'node:crypto'

import type { Incident, Monitor, StatusFile } from './types'

/**
 * GET /api/support/outages — what the support assistant needs to know before
 * it answers a resident: which complexes are down right now, and since when.
 * Kept apart from the route so it can be tested without a GitHub token.
 */

/** Older than this, the data says nothing about now: the monitor itself has stopped. */
export const SUPPORT_STALE_MS = 2 * 3600_000

export interface SupportComplex {
  id: string
  name: string
  url: string
  status: 'UP' | 'DOWN' | 'PAUSED'
  /** Start of the open incident, DOWN only. */
  since: string | null
  error: string | null
  lastCheck: string | null
  /** Per-camera status is not collected yet. */
  cameras: null
}

export interface SupportOutagesResponse {
  updatedAt: string | null
  stale: boolean
  complexes: SupportComplex[]
}

/** Constant-time, and the hashes make it length-independent too. */
export function tokenMatches(provided: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return provided.length > 0 && timingSafeEqual(digest(provided), digest(expected))
}

/** Origin and path only: no query, fragment or user:password. Unparseable gives "". */
function publicUrl(raw: string): string {
  try {
    const url = new URL(raw)
    return url.origin + url.pathname
  } catch {
    return ''
  }
}

export function buildOutages(
  monitors: Monitor[],
  status: StatusFile,
  incidents: Incident[],
  now: number,
): SupportOutagesResponse {
  const updatedAt = status.updatedAt || null
  const age = updatedAt ? now - new Date(updatedAt).getTime() : NaN

  return {
    updatedAt,
    // NaN (never checked, unreadable date) fails the comparison, so it counts as stale.
    stale: !(age <= SUPPORT_STALE_MS),
    complexes: monitors.map((monitor) => {
      const state = status.monitors[monitor.id]
      // A monitor that has not been checked yet has no known outage.
      const current = !monitor.enabled ? 'PAUSED' : state?.status === 'DOWN' ? 'DOWN' : 'UP'
      const openSince = incidents
        .filter((incident) => incident.monitorId === monitor.id && !incident.endedAt)
        .map((incident) => incident.startedAt)
        .sort()
        .pop()

      return {
        id: monitor.id,
        name: monitor.name,
        url: publicUrl(monitor.url),
        status: current,
        since: current === 'DOWN' ? (openSince ?? state?.since ?? null) : null,
        error: current === 'DOWN' ? (state?.error ?? null) : null,
        lastCheck: state?.lastCheck ?? null,
        cameras: null,
      }
    }),
  }
}

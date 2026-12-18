import { errorResponse, jsonResponse } from '@/lib/api'
import { getIncidents, getMonitors, getStatus } from '@/lib/storage'
import { buildOutages, tokenMatches } from '@/lib/support'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/support/outages — read-only status of every complex for the SvoyApp
 * support assistant, which has no dashboard session. Bearer SUPPORT_API_TOKEN;
 * without the variable the endpoint refuses to answer at all.
 */
export async function GET(request: Request) {
  const expected = process.env.SUPPORT_API_TOKEN
  if (!expected) {
    return jsonResponse({ error: 'Support API is not configured' }, { status: 503 })
  }
  const provided = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? ''
  if (!tokenMatches(provided, expected)) {
    return jsonResponse({ error: 'Invalid support token' }, { status: 401 })
  }

  try {
    const [{ monitors }, status, { incidents }] = await Promise.all([
      getMonitors(),
      getStatus(),
      getIncidents(),
    ])
    return jsonResponse(buildOutages(monitors, status, incidents, Date.now()))
  } catch (error) {
    return errorResponse(error)
  }
}

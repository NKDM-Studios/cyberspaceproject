// The site is chosen by local configuration. A meeting point can confirm
// availability for that exact origin, never set a link or accept an owner command.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { legalSite } from './personal.mjs'

export function flightOrigin(test) {
  const local = process.env.N0_TEST_FLIGHT_ORIGIN
  if (
    test &&
    process.env.N0_ONLY === 'loopback' &&
    /^test-/.test(process.env.N0_CHANNEL ?? '') &&
    /^http:\/\/127\.0\.0\.1:17\d{3}$/.test(local ?? '')
  )
    return local
  try {
    return legalSite(JSON.parse(readFileSync(resolve(import.meta.dirname, 'project.json'), 'utf8')))
  } catch {
    return null
  }
}

export function flightBridge(channel, origin, visible) {
  const calls = new Map(),
    off = { state: 'off', available: false }
  channel.on('message', (m) => {
    if (m?.type === 'flight-answer') calls.get(m.id)?.(m.value)
  })
  channel.on('disconnect', () => {
    for (const done of calls.values()) done(off)
  })
  const stop = () => {
    if (channel.connected) channel.send({ type: 'flight-stop' }, () => {})
  }
  function send(action) {
    if (!origin || !channel.connected || !visible() || calls.size >= 4) return off
    const id = randomUUID()
    return new Promise((resolve) => {
      const done = (value) => {
        calls.delete(id)
        clearTimeout(timeout)
        resolve(visible() ? value : off)
      }
      const timeout = setTimeout(() => done(off), 1600)
      calls.set(id, done)
      channel.send({ type: 'flight-owner', id, origin, action }, (error) => {
        if (error) done(off)
      })
    })
  }
  return { stop, send }
}

export async function pilotRequest(req, end, body, owner, port, actor) {
  const h = req.headers
  if (
    !owner ||
    req.method !== 'POST' ||
    !['localhost', '127.0.0.1', '[::1]'].some((host) => h.host === host + ':' + port) ||
    h.origin !== 'http://' + h.host ||
    h['sec-fetch-site'] !== 'same-origin' ||
    h['content-type']?.split(';')[0] !== 'application/json'
  )
    return end(403)
  const pilot = actor(),
    action = await body(req, 3072)
  if (pilot !== actor()) return end(409)
  if (!pilot)
    return end(
      200,
      JSON.stringify({ state: 'off', available: false }),
      'application/json',
      'no-store',
    )
  const result = await pilot.flight.send(action)
  if (pilot !== actor()) return end(409)
  return end(200, JSON.stringify(result), 'application/json', 'no-store')
}

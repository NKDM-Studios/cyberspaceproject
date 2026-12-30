// Opt-in public poses at the first configured meeting point, independent of the encrypted
// conversation. Only anonymous light data reaches the viewer. A room never grants permission to
// contact another node.
import { createHash } from 'node:crypto'
import { authentic, keyId, signed } from './cards.mjs'
import { paused } from './break.mjs'

import { applyLights } from './lights.mjs'
const label = (code, key) =>
  createHash('sha256')
    .update(code + key)
    .digest('hex')
    .slice(0, 16)
export function publicRoom(point, secret, report) {
  const key = keyId(secret),
    rows = new Map()
  let socket,
    code = '',
    latest,
    phase = 0,
    retry = 0,
    timer,
    sent = 0,
    nonce,
    previous,
    pending,
    idle,
    period = 500
  function stop() {
    const old = socket
    socket = null
    clearTimeout(timer)
    clearTimeout(pending)
    clearTimeout(idle)
    previous = undefined
    sent = 0
    period = 500
    phase = 0
    rows.clear()
    if (code) report(code, null)
    code = ''
    try {
      old?.close()
    } catch {}
  }
  function send() {
    clearTimeout(pending)
    if (phase !== 2 || socket?.readyState !== 1) return
    const text = JSON.stringify(latest)
    if (previous === text) return
    const left = sent + period - Date.now()
    if (left > 0) {
      pending = setTimeout(send, left)
      return
    }
    socket.send(text)
    previous = text
    sent = Date.now()
  }
  function pulse(v) {
    if (!v) return stop()
    if (v.code !== code) stop()
    if (Date.now() < retry) return
    clearTimeout(idle)
    idle = setTimeout(stop, 6000)
    latest = [
      ...v.position.map((n) => Math.round(n * 10)),
      ...v.direction.map((n) => Math.round(n * 100)),
    ]
    if (socket) return send()
    code = v.code
    const id = label(code, key)
    const ws = (socket = new WebSocket(
      point.url.replace(/^http/, 'ws') + '/room/' + code + '/' + id,
    ))
    const fail = () => {
      if (socket !== ws) return
      retry = Date.now() + 5000 + Math.random() * 5000
      stop()
    }
    ws.addEventListener('close', fail)
    ws.addEventListener('error', fail)
    timer = setTimeout(fail, 4000)
    ws.addEventListener('message', (e) => {
      if (socket !== ws) return
      try {
        if (typeof e.data !== 'string' || e.data.length > 80000) throw Error('size')
        const msg = JSON.parse(e.data)
        if (phase === 0) {
          if (!authentic(msg, point.key, 30000)) throw Error('identity')
          nonce = msg.nonce
          ws.send(
            JSON.stringify(
              signed({ type: 'pose-join', point: point.key, key, code, nonce: msg.nonce }, secret),
            ),
          )
          phase = 1
        } else if (msg === 'wait' || msg?.type === 'pause') {
          retry = msg === 'wait' ? Date.now() + 60000 : paused(msg, point.key, nonce)
          stop()
        } else if (phase === 1 && msg === 'queued') {
          clearTimeout(timer)
          timer = setTimeout(fail, 130000)
        } else if (phase === 2 && (msg === 'slow' || msg === 'normal')) {
          period = msg === 'slow' ? 1000 : 500
          send()
        } else if (phase === 1) {
          if (msg !== 'joined') throw Error('room')
          clearTimeout(timer)
          phase = 2
          send()
        } else {
          applyLights(rows, msg, id)
          report(code, [...rows.values()])
        }
      } catch {
        fail()
      }
    })
  }
  return { pulse, stop }
}

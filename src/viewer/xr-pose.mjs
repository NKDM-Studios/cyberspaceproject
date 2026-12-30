// Optional head and wrist transforms in millimetres. Positions are relative to the avatar, hand
// offsets to the head. No finger joints, play area, IPD, headset identity, room coordinates or
// timestamps are included.
const error = () => {
  throw Error('Invalid XR pose')
}
function triple(a, n) {
  if (!Array.isArray(a) || a.length !== n || !a.every(Number.isFinite)) error()
}
function check(part, radius) {
  triple(part?.position, 3)
  triple(part.orientation, 4)
  if (Math.hypot(...part.position) > radius || Math.abs(Math.hypot(...part.orientation) - 1) > 0.02)
    error()
}
function encode(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}

export function packPose({ head, left, right }) {
  const flags = Number(!!left) + Number(!!right) * 2
  const bytes = new Uint8Array(11 + (left ? 10 : 0) + (right ? 10 : 0)),
    view = new DataView(bytes.buffer)
  bytes[0] = flags
  let at = 1
  for (const part of [head, left, right]) {
    if (!part && at !== 1) continue
    check(part, at === 1 ? 2.5 : 1.55)
    for (const n of part.position) {
      view.setInt16(at, Math.round(n * 1000))
      at += 2
    }
    for (const n of part.orientation) view.setInt8(at++, Math.round(n * 127))
  }
  return encode(bytes)
}

export function unpackPose(text) {
  if (
    typeof text !== 'string' ||
    ![15, 28, 42].includes(text.length) ||
    !/^[a-zA-Z0-9_-]+$/.test(text)
  )
    error()
  const bytes = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  )
  const flags = bytes[0],
    view = new DataView(bytes.buffer)
  if (
    flags > 3 ||
    bytes.length !== 11 + (flags & 1 ? 10 : 0) + (flags & 2 ? 10 : 0) ||
    encode(bytes) !== text
  )
    error()
  let at = 1
  function read(radius) {
    const position = Array.from({ length: 3 }, () => {
      at += 2
      return view.getInt16(at - 2) / 1000
    })
    const orientation = Array.from({ length: 4 }, () => view.getInt8(at++) / 127)
    if (orientation.some((n) => n < -1)) error()
    const out = { position, orientation }
    check(out, radius)
    const length = Math.hypot(...orientation)
    out.orientation = orientation.map((n) => n / length)
    return out
  }
  return {
    head: read(2.501),
    left: flags & 1 ? read(1.551) : null,
    right: flags & 2 ? read(1.551) : null,
  }
}

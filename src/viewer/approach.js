// Decides which nodes need their description loaded. While travelling, only the destination counts.
// A node passed on the way must stay near for a moment before any data is fetched.
// Without a local node the verified connection supplies the cards, so nothing is requested.
import { local } from './host.js'

const nothing = async () => ({ ok: false })

export function approach({
  receive,
  loaded,
  request = local ? fetch : nothing,
  now = () => performance.now(),
}) {
  const running = new Map(),
    firstSeen = new Map()
  let wanted = new Set(),
    target = null
  function cancel(n) {
    const job = running.get(n)
    if (!job) return
    running.delete(n)
    job.controller.abort()
    if (n.loading?.stage === 'files') n.stale = true
    n.loading = null
  }
  function launch(n, stage, load) {
    const controller = new AbortController(),
      { signal } = controller
    n.loading = { stage, signal, progress: 0 }
    const onProgress = (part) => {
      if (n.loading?.signal === signal) n.loading.progress = Math.max(0, Math.min(1, part))
    }
    const job = { controller }
    running.set(n, job)
    return (job.promise = Promise.resolve()
      .then(() => (signal.aborted ? [] : load({ signal, onProgress })))
      .catch(() => {
        // An absent owner has nothing beyond the cached data.
        if (!signal.aborted) n.retryAfter = n.away ? Infinity : now() + 5000
        return []
      })
      .finally(() => {
        if (running.get(n) === job) {
          running.delete(n)
          n.loading = null
        }
      }))
  }
  function load(n) {
    if (
      !n?.real ||
      n.own ||
      !n.hash ||
      n.text ||
      n.retryAfter > now() ||
      running.has(n) ||
      running.size >= 2
    )
      return
    const hash = n.hash
    return launch(n, 'description', async ({ signal, onProgress }) => {
      const response = await request('description/' + n.key, {
        signal,
        cache: 'no-store',
        redirect: 'error',
      })
      if (!response.ok) throw Error('Description unavailable')
      const reader = response.body.getReader(),
        decoder = new TextDecoder()
      const total = +response.headers.get('content-length') || n.bytes || 65536
      let size = 0,
        text = ''
      while (!signal.aborted) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.length
        if (size > 65536) {
          await reader.cancel()
          throw Error('Description too large')
        }
        text += decoder.decode(value, { stream: true })
        onProgress(size / total)
      }
      if (n.hash === hash && !signal.aborted && wanted.has(n)) {
        n.fileBytes = JSON.parse(response.headers.get('x-file-bytes') || '{}')
        loaded(n, text + decoder.decode())
      }
    })
  }
  function update(near, { destination = null, fast = false } = {}) {
    target = destination
    const next = new Set()
    if (target?.real && !target.own) next.add(target)
    if (!fast) for (const n of near) if (n.real && !n.own) next.add(n)
    for (const n of wanted)
      if (!next.has(n)) {
        cancel(n)
        firstSeen.delete(n)
      }
    wanted = next
    const at = now()
    for (const n of next) {
      if (!firstSeen.has(n)) firstSeen.set(n, at)
      if (n === target || at - firstSeen.get(n) >= 250) load(n)
    }
  }
  function assets(n, fn) {
    if (n.own || !n.real) return fn({})
    if (!wanted.has(n) || running.has(n) || running.size >= 2) return null
    return launch(n, 'files', fn)
  }
  const allowed = (n) =>
    n.own || !n.real || (wanted.has(n) && (!!n.text || (!!n.away && n.retryAfter === Infinity)))
  const visit = (n) => update([], { destination: n, fast: true })
  const clear = () => visit(null)

  // A page belongs to this tab. The stream invalidates the data of other pages.
  let serial = 0,
    focus = '',
    aim = '',
    space = 'central',
    counts = {},
    topics = {},
    controller
  function page(value) {
    counts = value.counts ?? {}
    topics = value.topics ?? {}
    receive(value.nodes, { counts, topics })
  }
  async function refresh() {
    controller?.abort()
    const turn = ++serial
    controller = new AbortController()
    try {
      const q = new URLSearchParams({ focus, target: aim, space })
      const r = await request('near?' + q, {
        signal: controller.signal,
        cache: 'no-store',
        redirect: 'error',
      })
      if (!r.ok) return
      const value = await r.json()
      if (serial === turn) page(value)
    } catch {}
  }
  function cards(nodes) {
    return local ? refresh() : page({ nodes })
  }
  async function ensure(n) {
    visit(n)
    await running.get(n)?.promise
    return !!(n.text && wanted.has(n))
  }
  return {
    update,
    allowed,
    assets,
    cancel,
    visit,
    clear,
    page,
    cards,
    ensure,
    locate(key) {
      aim = key
      return refresh()
    },
    focus(key) {
      if (key && key !== focus) {
        focus = key
        aim = ''
        return refresh()
      }
    },
    change(spaceId) {
      space = spaceId ?? 'central'
      focus = aim = ''
      clear()
      return refresh()
    },
    get counts() {
      return { counts, topics }
    },
  }
}

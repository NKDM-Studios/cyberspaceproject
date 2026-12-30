// Tests that switching the home network off and on keeps address, avatar and visibility
// consistent between two local programs.
//   node tools/test-renew.mjs <absolute test folder>
import assert from 'node:assert/strict'
import { lab, until } from './test-program.mjs'
await lab(process.argv[2], async ({ node }) => {
  const ports = [17520, 17530]
  const a = await node(ports[0], undefined, ports, ports[0], { ask: true })
  const b = await node(ports[1], 'East', ports)
  const watch = new AbortController()
  const stream = await fetch(a.url + '/live', { signal: watch.signal })
  assert.equal(stream.status, 200)
  try {
    const text = '<avatar name="Wave"><ball color="#80bbef"/></avatar>'
    const { saved } = await (await a.post('/avatars', { action: 'save', text })).json()
    assert.equal((await a.post('/avatars', { action: 'activate', id: saved.id })).status, 200)
    assert.equal((await a.post('/me', { text: '<node name="West"/>', online: true })).status, 200)
    const visible = async () =>
      (await b.get('/world.json')).nodes.find((n) => n.address === a.address)
    const pulse = async (who, avatar) =>
      who.post('/talk', {
        action: 'presence',
        place: 'central',
        avatar,
        position: [1, 2, 3],
        direction: [0, 0, -1],
      })
    assert.equal(await visible(), undefined)
    for (const home of [true, false, true]) {
      const r = await a.post('/network', { home })
      assert.equal(r.status, 200)
      assert.equal((await r.json()).address, a.address)
      if (!home) {
        await until(
          async () =>
            !(await a.get('/world.json')).nodes.some((n) => n.address === b.address && !n.away),
        )
        continue
      }
      await until(async () => (await visible())?.here === true, 18000)
      const profile = await until(async () => {
        await Promise.all([pulse(a, 'vwest'), pulse(b, 'veast')])
        const p = (await b.get('/talk')).visitors[0]
        return p?.model?.hash === saved.hash && p
      })
      const response = await b.post('/avatars', {
        action: 'fetch',
        key: profile.key,
        hash: saved.hash,
      })
      assert.equal(await response.text(), text)
    }
    watch.abort()
    await until(async () => {
      const p = await visible()
      return p && !p.here
    }, 15000)
    console.log(
      'PASS home on/off/on, same identity, star after renewal, avatar delivered twice, star out after viewer departure',
    )
  } finally {
    watch.abort()
  }
})

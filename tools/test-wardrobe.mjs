// Tests the avatar wardrobe between two local programs: saving, activating, limits and
// fetching.
//   node tools/test-wardrobe.mjs <absolute test folder>
import assert from 'node:assert/strict'
import { lab, until } from './test-program.mjs'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

await lab(process.argv[2], async ({ node }) => {
  const ports = [17640, 17650]
  const a = await node(17640, 'North', ports),
    b = await node(17650, 'South', ports)
  const act = async (n, action, p = {}, status = 200) => {
    const r = await n.post('/avatars', { action, ...p })
    assert.equal(r.status, status, action)
    return status === 200 && action === 'fetch' ? r.text() : r.json()
  }
  assert.equal(
    (await a.post('/avatars', { action: 'limit', limit: 0 }, 'http://localhost:17640')).status,
    403,
  )
  await act(a, 'limit', { limit: 13 }, 422)
  await act(a, 'activate', { id: '../secret' }, 422)
  await act(a, 'save', { text: '<avatar name="No"><say/></avatar>' }, 422)
  const text = '<avatar name="Star"><ball color="#76bacc"/></avatar>'
  const { saved, active } = await act(a, 'save', { text })
  assert.equal(active, null)
  const { id, hash } = saved
  await act(a, 'activate', { id })
  await until(async () => (await b.get('/world.json')).nodes.length === 2)
  const pulse = async (who, avatar) =>
    who.post('/talk', {
      action: 'presence',
      place: 'central',
      avatar,
      position: [1, 2, 3],
      direction: [0, 0, -1],
    })
  const card = async () => {
    await Promise.all([pulse(a, 'vnorth'), pulse(b, 'vsouth')])
    return (await b.get('/talk')).visitors[0]
  }
  const { key } = await until(async () => {
    const v = await card()
    return v?.model?.hash === hash && v
  })
  await act(b, 'fetch', { key, hash: '0'.repeat(64) }, 403)
  assert.equal(await act(b, 'fetch', { key, hash }), text)
  writeFileSync(join(b.dir, 'cache', 'avatars', hash), 'damaged')
  assert.equal(await act(b, 'fetch', { key, hash }), text)
  await act(b, 'block', { key, value: true })
  await act(b, 'fetch', { key, hash }, 403)
  await act(b, 'limit', { limit: 0 })
  await b.stop()
  const back = await node(17650, undefined, ports)
  assert.deepEqual((await back.get('/avatars')).view, { limit: 0, blocked: [key] })
  await act(back, 'limit', { limit: 12 })
  await act(back, 'fetch', { key, hash }, 403)
  await a.stop()
  const again = await node(17640, undefined, ports)
  assert.equal((await again.get('/avatars')).active, id)
  assert.equal((await act(again, 'read', { id })).text, text)
  console.log(
    'PASS two nodes, active profile, presence, cache repair, per-person and global protection across restarts',
  )
})

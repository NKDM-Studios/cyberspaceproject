// Test visitor that circles a running node for some seconds. Run it on another computer to
// check that both see each other.
//   node tools/traveller.mjs "Living room" [seconds] [port]
const [title, seconds = '20', port = '7300'] = process.argv.slice(2),
  base = `http://127.0.0.1:${port}`
const world = await fetch(base + '/world.json').then((r) => r.json()),
  node = world.nodes.find((n) => n.title === title)
if (!node) {
  console.log(
    'not found, running:',
    world.nodes.map((n) => n.title),
  )
  process.exit(1)
}
const count = {},
  t0 = Date.now()
while (Date.now() - t0 < seconds * 1000) {
  const a = (Date.now() - t0) / 5000,
    r = 70
  const s = await fetch(base + '/pose', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({
      node: node.key,
      id: 'test-' + process.pid,
      position: [Math.sin(a) * r, 12 + Math.sin(a * 2) * 6, Math.cos(a) * r],
      direction: [Math.cos(a), 0, -Math.sin(a)],
    }),
  }).then(
    (r) => r.status,
    () => 'error',
  )
  count[s] = (count[s] ?? 0) + 1
  await new Promise((r) => setTimeout(r, 130))
}
console.log(title, count)

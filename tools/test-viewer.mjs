// Uses the viewer as a user does, in a headless Chrome: clicks, typing, flights, publishing.
// It renames and redesigns the node, so it only accepts one whose data lies in a "_temp" folder.
//   node tools/test-viewer.mjs <base> [part ...]
// Parts: enter, travel, ride, gates, walls, holo, solid, design, orders, build, ai, place, settings
// (each about 15 s, independent, one after the other). The part "ai" also talks to the node as
// an AI client does: it needs a node started with --test and the same N0_CHANNEL here.
import { spawn } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { connect } from './mcp-client.mjs'
import { disposable } from './disposable.mjs'
const [base, ...parts] = process.argv.slice(2)
await disposable(base)
const port = await new Promise((r) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => r(port))
    })
  }),
  wait = (ms) => new Promise((r) => setTimeout(r, ms))
const chrome = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    '--mute-audio',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${path.resolve('_temp/chrome-profile')}-${port}`,
    '--no-first-run',
    '--accept-lang=de-DE,de',
    '--use-angle=d3d11',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--window-size=1400,860',
    'about:blank',
  ],
  { stdio: 'ignore' },
)
let target
for (let i = 0; i < 50 && !target; i++) {
  await wait(200)
  target = await fetch(`http://127.0.0.1:${port}/json/list`)
    .then((r) => r.json())
    .then((l) => l.find((t) => t.type === 'page'))
    .catch(() => null)
}
const ws = new WebSocket(target.webSocketDebuggerUrl),
  open = new Map(),
  problems = []
let id = 0,
  bad = 0
await new Promise((r) => {
  ws.onopen = r
})
const send = (method, params = {}) =>
  new Promise((ok, no) => {
    open.set(++id, { ok, no })
    ws.send(JSON.stringify({ id, method, params }))
  })
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id) {
    const p = open.get(m.id)
    open.delete(m.id)
    m.error ? p.no(new Error(m.error.message)) : p.ok(m.result)
  }
  if (m.method === 'Runtime.exceptionThrown')
    problems.push(
      m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text,
    )
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
    problems.push(m.params.args.map((a) => a.value ?? a.description).join(' '))
}
const run = async (x) => {
  const r = await send('Runtime.evaluate', {
    expression: x,
    awaitPromise: true,
    returnByValue: true,
  })
  if (r.exceptionDetails) throw new Error(x + ' → ' + r.exceptionDetails.exception?.description)
  return r.result.value
}
const until = async (x, ms = 7000) => {
  const t = Date.now()
  while (Date.now() - t < ms) {
    if (await run(x)) return true
    await wait(120)
  }
  return false
}
const ok = (what, good) => {
  console.log(good ? 'PASS' : 'FAIL', what)
  if (!good) bad++
}
const point = (sel) =>
  run(
    `(() => { const r = ${sel}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
  )
const mouse = (type, x, y, more = {}) =>
  send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: 'left',
    clickCount: 1,
    buttons: type === 'mouseReleased' ? 0 : 1,
    ...more,
  })
const click = async (sel) => {
  const [x, y] = await point(sel)
  await mouse('mousePressed', x, y)
  await mouse('mouseReleased', x, y)
  await wait(120)
}
const text = (t) => send('Input.insertText', { text: t })
const key = async (code, ms = 60, k = code) => {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    code,
    key: k,
    windowsVirtualKeyCode: k === 'Enter' ? 13 : 0,
    text: k === 'Enter' ? '\r' : undefined,
  })
  await wait(ms)
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k })
}
const go = async (q) => {
  await send('Page.navigate', { url: base + q })
  await wait(300)
  await until('document.body?.classList.contains("ready") && viewer.stats.frames > 10', 12000)
}
const Q = (s) => `document.querySelector('${s}')`,
  idle = '!viewer.flight.trip',
  far = 'viewer.flight.pos.distanceTo(viewer.mine.goal)'
// A freshly started program also asks once about the home network.
const agree = async () => {
  await click(Q('#public-preview .main'))
  const more =
    "[...document.querySelectorAll('dialog[open] button')].find(b => b.id !== " +
    "'x' && !b.closest('#public-preview') && b.getClientRects().length)"
  if (
    (await run(
      'fetch("world.json").then(r => r.json()).then(w => w.me.network?.asks && w.me.network.home === null)',
    )) &&
    (await until('!!' + more, 2500))
  )
    await click(more)
}
const PARTS = {
  async enter() {
    if ((await fetch(base + 'world.json').then((r) => r.json())).me.text)
      console.log('SKIP the very first start: this node has been used before')
    else {
      await go('?minute=8')
      ok(
        'the very first start: the world, no question in front of it',
        await run(
          `${Q('#first')}.hidden && ${Q('#bar')}.getClientRects().length > 0 && !document.querySelector('dialog[open]') && !!viewer.flight.trip`,
        ),
      )
      const line = `(e => !e.classList.contains('gone') && getComputedStyle(e).opacity > 0.5 && e.innerText.trim())(${Q('#help')})`,
        city = 'viewer.flight.pos.length()',
        far0 = await run(city)
      ok(
        'one line says how to move',
        (await run(line)) === 'Rechte Maustaste: umsehen · W A S D: fliegen · Klick: wählen',
      )
      await wait(3000)
      ok(
        'it starts with the earth and glides nearer by itself',
        await run(
          `viewer.space.order === 'earth' && ${city} < ${far0} * 0.98 && !!viewer.flight.trip`,
        ),
      )
      ok(
        'the own node is there, quiet, and nobody else sees it',
        await until(
          'fetch("world.json").then(r => r.json()).then(w => /name="Mein ' +
            'Knoten"/.test(w.me.text) && !w.me.online && !w.nodes.some(n => n.own))',
        ),
      )
      ok('nothing offered yet', await run(`${Q('#settle')}.hidden`))
      ok(
        'after a while a quiet button at the edge',
        await until(`!${Q('#settle')}.hidden && ${Q('#first')}.hidden`, 9000),
      )
      await key('KeyW', 300)
      ok('the line goes with the first movement', await until(`!${line}`, 3000))
      await click(Q('#settle'))
      ok(
        'the button opens the question, without a name in it',
        await until(`!${Q('#first')}.hidden && !${Q('#myname')}.value`),
      )
      await key('Escape')
      await run('viewer.design.close()')
      ok(
        'left without an answer: still the quiet node',
        await run('viewer.design.untouched && viewer.mine.name === "Mein Knoten"'),
      )
      await click(Q('#home'))
      ok('"Zu mir" leads there as well', await until(`!${Q('#first')}.hidden`))
    }
    await go('?first')
    ok(
      'asked for: the question for the name',
      await run(`!${Q('#first')}.hidden && ${Q('#bar')}.getClientRects().length === 0`),
    )
    await click(Q('#first .main'))
    ok('nobody enters without a name', await run(`!${Q('#first')}.hidden`))
    await click(Q('#first .forms button:nth-child(3)'))
    await click(Q('#myname'))
    await text('Probe & <Eins>')
    ok(
      'the choice is visible at once',
      await run(
        'viewer.mine.doc.attrs.form === "crystal" && viewer.mine.name === "Probe & <Eins>"',
      ),
    )
    await click(Q('#quiet'))
    ok('inside, not visible', await until(`${Q('#first')}.hidden && !viewer.design.me.online`))
    ok(
      'the node knows it',
      await run(
        'fetch("world.json").then(r => r.json()).then(w => /name="Probe &amp; &lt;' +
          'Eins>"/.test(w.me.text.replace(/&gt;/g, ">")) && !w.nodes.some(n => n.own))',
      ),
    )
    await go('')
    ok(
      'next start shows the earth, the own node is in the world',
      (await until(`viewer.space.order === 'earth' && !!viewer.mine && ${idle}`, 9000)) &&
        (await run(`${Q('#first')}.hidden`)),
    )
  },
  async travel() {
    await go('?at=x40&still')
    await until(idle)
    await go('?at=x40')
    await until(idle)
    const p = await run('viewer.flight.pos.toArray()')
    await key('KeyW', 700)
    await wait(200)
    const moved = await run(
      `viewer.flight.pos.distanceTo(viewer.flight.pos.clone().fromArray(${JSON.stringify(p)}))`,
    )
    ok(`flying with W (${Math.round(moved)} units)`, moved > 5)
    const q = await run('viewer.flight.quat.toArray()')
    const drag = async (button, buttons) => {
      await mouse('mousePressed', 700, 300, { button, buttons })
      for (let i = 1; i <= 10; i++)
        await mouse('mouseMoved', 700 + i * 20, 300, { button, buttons })
      await mouse('mouseReleased', 900, 300, { button })
      await wait(200)
      return run(
        `viewer.flight.quat.angleTo(viewer.flight.quat.clone().fromArray(${JSON.stringify(q)}))`,
      )
    }
    ok('the left button never turns the view', (await drag('left', 1)) < 0.01)
    ok('the right button held turns it', (await drag('right', 2)) > 0.3)
    ok('and lets go again', await run('!viewer.flight.turning && !document.pointerLockElement'))
    ok(
      'no menu of the browser, nowhere',
      await run(
        `['#view', '#bar', '#address', 'body'].every(s => !document.querySelector(s).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))`,
      ),
    )
    const y = await run('viewer.flight.pos.y')
    await key('Space', 500)
    const up = await run('viewer.flight.pos.y')
    await key('KeyC', 900)
    ok('up with Space, down with C', up > y + 1 && (await run('viewer.flight.pos.y')) < up - 1)
    await key('Space', 500)
    const high = await run('viewer.flight.pos.y')
    await key('ControlLeft', 900)
    ok('down with the left Ctrl', (await run('viewer.flight.pos.y')) < high - 1)
    const lean =
        'Math.asin(viewer.flight.pos.clone().set(1, 0, 0).applyQuaternion(viewer.flight.quat).y) * 57.3',
      a0 = await run(lean)
    await key('KeyQ', 600)
    await wait(500)
    const a1 = await run(lean)
    ok(`Q rolls to the left, the right side rises (${Math.round(a1 - a0)}°)`, a1 - a0 > 25)
    const z = await run('viewer.flight.forward.toArray()')
    await key('KeyE', 600)
    await wait(500)
    ok(
      'E rolls back to the same position',
      Math.abs((await run(lean)) - a0) < 6 &&
        (await run(
          `viewer.flight.forward.angleTo(viewer.flight.pos.clone().fromArray(${JSON.stringify(z)}))`,
        )) < 0.01,
    )
    await key('KeyE', 900)
    await key('KeyR')
    ok('R brings it upright', await until(`Math.abs(${lean}) < 1`, 4000))
    await click(Q('#address'))
    ok(
      'suggestions with the own node first',
      await run(`${Q('#hints')}.querySelector('span')?.textContent === 'Ihr Knoten'`),
    )
    const n = await run('({ name: viewer.space.examples[900].name, key: "x900" })')
    await text(n.name)
    await key('Enter', 50, 'Enter')
    ok('going to a name', await until(`viewer.state.selected?.name === ${JSON.stringify(n.name)}`))
    ok(
      'arrives in front of it',
      (await until(idle)) &&
        (await run(
          '(d => d > 20 && d < 700)(viewer.flight.pos.distanceTo(viewer.state.selected.goal))',
        )),
    )
    const link = Q('#card button.row')
    const to = await run(`${link}?.querySelector('b').textContent`)
    await click(link)
    ok(
      'following a link',
      await until(`viewer.state.selected?.name === ${JSON.stringify(to)} && ${idle}`),
    )
    await click(Q('#back'))
    ok('back', await until(`viewer.state.selected?.name === ${JSON.stringify(n.name)}`))
    await until(idle)
    await click(Q('#home'))
    ok(
      'back to me',
      await until(`${idle} && viewer.state.selected === viewer.mine && ${far} < 900`),
    )
    // A new node opens its design there; the address field returns after closing it.
    await run('viewer.design.close()')
    await click(Q('#address'))
    await text('gibt es nicht')
    ok('unknown address says so', await until(`/Niemand/.test(${Q('#hints')}.textContent)`, 3000))
  },
  async ride() {
    await go('?at=x40')
    await until(idle)
    // The ride hides the menu. Anything that ends it, including a search, must restore it.
    const ride = async () => {
      await run('viewer.town.on.start("tour")')
      return until('!!viewer.flight.ride && document.body.classList.contains("riding")')
    }
    const back = `!viewer.flight.ride && !document.body.classList.contains('riding') && getComputedStyle(${Q('#bar')}).pointerEvents !== 'none'`
    ok('the ride hides the menu', await ride())
    await key('Escape')
    ok('Escape ends it, the menu is back', await until(back, 1500))
    await ride()
    await key('KeyX')
    ok('so does any other key', await until(back, 1500))
    await ride()
    await run('viewer.town.enter()')
    ok('and every other journey', await until(back, 1500))
    await until(idle, 9000)
  },
  async holo() {
    // Quick search: blurs the world behind it, finds, keeps bookmarks, flies and jumps.
    await go('')
    await until(idle)
    const H = 'viewer.holo.open'
    const rows = (s) =>
      `[...document.querySelectorAll('#holo ${s}')].filter(e => e.getClientRects().length)`
    await run('viewer.openPlace("central")')
    await wait(400)
    await until(idle)
    await click(Q('#holo-button'))
    ok(
      'the button opens it, one can type at once',
      await until(
        `${H} && document.activeElement.id === "address" && !document.activeElement.value`,
      ),
    )
    ok(
      'only what lies behind the writing is out of focus',
      await run(
        `/blur/.test(getComputedStyle(${Q('.holo-air')}).backdropFilter) && getComputedStyle(${Q('#holo')}).backgroundColor === 'rgba(0, 0, 0, 0)'`,
      ),
    )
    ok(
      'the menu does not shine through',
      await run("document.elementFromPoint(30, innerHeight / 2).id === 'holo-shade'"),
    )
    const count = 'viewer.holo.content().places.length',
      n0 = await run(count)
    await run(`${rows('[data-holo=save]')}[0]?.click()`)
    ok('a place becomes a bookmark', (await run(count)) === n0 + 1 && (await run(H)))
    await run(`${rows('.holo-row .x')}.at(-1).click()`)
    ok('and goes again', (await run(count)) === n0)
    await text('berl')
    ok(
      'typing lists what fits',
      await until(
        `${rows('#hints button')}.some(b => /Berlin/.test(b.textContent)) && !${rows('.holo-columns')}.length`,
      ),
    )
    await key('ArrowDown')
    ok(
      'the arrow goes into the list',
      await run(`document.activeElement === ${rows('#hints button')}[0]`),
    )
    await key('ArrowUp')
    ok('and back to the field', await run('document.activeElement.id === "address"'))
    await key('Enter', 50, 'Enter')
    ok(
      'Enter flies there and the panel is gone',
      await until(`!${H} && viewer.state.place?.path === "city/de"`),
    )
    await until(idle, 12000)
    await run('viewer.holo.show()')
    await run(
      `${rows('[data-holo=overview]')}[0].dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true }))`,
    )
    await wait(500)
    ok('with Shift it is a jump', await run(`${idle} && !${H}`))
    await key('KeyM')
    await until(H)
    await text('gibt es nicht')
    await key('Enter', 50, 'Enter')
    await wait(300)
    ok(
      'without a hit it stays and says so',
      await run(`${H} && /Niemand/.test(${Q('#hints')}.textContent)`),
    )
    await key('Escape')
    ok(
      'Escape closes it, the address bar is back',
      await run(`!${H} && !!document.querySelector('body > #go #hints')`),
    )
  },
  async walls() {
    // The glass of a city is solid from both sides; only its gate leads through.
    const HULL = 2400
    const place = (city, turn, from, to) =>
        run(`(() => { const v = viewer, f = v.flight, c = ${city}, a = (c.turn ?? 0) + ${turn}, cam = v.stage.camera, home = c.group.position;
          f.trip = f.orbit = null; f.halt(); f.vel.set(0, 0, 0);
          const p = (r) => home.clone().set(Math.sin(a) * r, 97, Math.cos(a) * r).add(home);
          f.pos.copy(p(${from})); v.town.was.copy(f.pos); cam.position.copy(f.pos); cam.up.set(0, 1, 0); cam.lookAt(p(${to})); f.quat.copy(cam.quaternion);
          window.far = [1e9, 0]; cancelAnimationFrame(window.watch);
          const g = () => { const d = f.pos.distanceTo(home); far[0] = Math.min(far[0], d); far[1] = Math.max(far[1], d); window.watch = requestAnimationFrame(g) }; g(); })()`),
      press = (type, code = 'KeyW') =>
        run(
          `document.body.dispatchEvent(new KeyboardEvent('${type}', { code: '${code}', bubbles: true }))`,
        ),
      fly = async (ms) => {
        await press('keydown', 'ShiftLeft')
        await press('keydown')
        await wait(ms)
        await press('keyup')
        await press('keyup', 'ShiftLeft')
        return run('window.far')
      },
      check = async (city, name) => {
        for (const turn of [0.5, 0.21]) {
          await place(city, turn, 3300, 0)
          const [low] = await fly(2200)
          ok(
            `${name}: no way in through the glass at ${turn} (nearest ${Math.round(low)})`,
            low > HULL * 0.985 && low < 2600,
          )
          await place(city, turn, 2250, 3000)
          const [, high] = await fly(1200)
          ok(
            `${name}: no way out through the glass at ${turn} (farthest ${Math.round(high)})`,
            high < HULL * 0.99 && high > 2300,
          )
        }
      }
    await go('?at=central&still')
    await until(idle)
    await check('viewer.town.city', 'Cyber Central')
    await go('?at=city/cn')
    await until('viewer.town.capitals.shown', 30000)
    await until(idle)
    const city = 'viewer.town.capitals.now.city',
      title = Q('#passage'),
      far = `viewer.flight.pos.distanceTo(${city}.group.position)`
    await check(city, 'Beijing')
    await place(city, 0, 2900, 0)
    await press('keydown')
    const begun = await until(`${title}.classList.contains('on')`, 8000),
      said = await run(`${title}.textContent`)
    await press('keyup')
    await until(idle)
    ok(`the gate of Beijing leads in: ${said}`, begun && said.length > 1 && (await run(far)) < 1800)
    await place(city, 0, 2100, 3000)
    await press('keydown')
    const out = await until(`viewer.flight.trip`, 8000)
    await press('keyup')
    await until(idle)
    ok('and out again', out && (await run(far)) > HULL * 1.3)
  },
  async gates() {
    // Through a gate with the key held down: the journey starts, shows its name and arrives.
    await go('')
    await until(idle)
    const through = async (deg, from, to, name, there) => {
      await run(`(() => { const v = viewer, V = v.flight.pos.constructor, a = ${deg} * Math.PI / 180, c = v.stage.camera; v.flight.trip = null; v.flight.halt();
        const p = r => v.town.at.clone().add(new V(Math.sin(a) * r, 97, Math.cos(a) * r)); v.flight.pos.copy(p(${from})); v.town.was.copy(v.flight.pos);
        c.position.copy(v.flight.pos); c.up.set(0, 1, 0); c.lookAt(p(${to})); v.flight.quat.copy(c.quaternion); })()`)
      const press = (type) =>
          run(
            `document.body.dispatchEvent(new KeyboardEvent('${type}', { code: 'KeyW', key: 'w', bubbles: true }))`,
          ),
        title = Q('#passage')
      await press('keydown')
      const begun = await until(`${title}.classList.contains('on')`, 5000),
        said = await run(`${title}.textContent`)
      await wait(300)
      const kept = await run('!!viewer.flight.trip'),
        seconds = await run('viewer.flight.trip?.seconds'),
        came = (await until(idle)) && (await run(there))
      await press('keyup')
      ok(
        `gate ${name}: ${said}, arrives, flight of ${seconds?.toFixed(1)} s`,
        begun &&
          seconds <= 3 &&
          kept &&
          came &&
          said.length > 1 &&
          (await until(`!${title}.classList.contains('on')`, 3000)),
      )
    }
    const away = 'viewer.flight.pos.distanceTo(viewer.town.at)'
    await through(0, 2600, 2000, 'into the city', away + ' < 1100')
    await through(90, 1800, 2400, 'out to the net', away + ' > 20000')
    await through(45, 560, 690, 'earth', "viewer.space.order === 'earth'")
    await through(315, 560, 690, 'own node', 'viewer.space.order && ' + away + ' > 5000')
    await run("viewer.arrange?.('address')")
  },
  async solid() {
    // Flight cannot pass through nodes, the earth or a tower.
    const face = (from, to) =>
        run(
          `(() => { const f = viewer.flight, V = a => f.pos.clone().fromArray(a), a = V(${from}), b = V(${to}); f.trip = f.orbit = null; f.vel.set(0, 0, 0); f.pos.copy(a); viewer.town.was.copy(a); f.level(); const m = viewer.stage.camera.matrixWorld.clone().lookAt(a, b, viewer.stage.camera.up); f.quat.setFromRotationMatrix(m); })()`,
        ),
      hold = async (ms, fast) => {
        if (fast)
          await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ShiftLeft', key: 'Shift' })
        await key('KeyW', ms)
        if (fast)
          await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift' })
      }
    const least = async (what, ms, fast) => {
      await run(
        `(() => { window.least = 1e9; const f = () => { window.least = Math.min(window.least, ${what}); window.watch = requestAnimationFrame(f); }; f(); })()`,
      )
      await hold(ms, fast)
      await wait(300)
      return run('(cancelAnimationFrame(window.watch), window.least)')
    }
    await go('?at=x40&still')
    await until(idle)
    await wait(600)
    const at = await run('viewer.state.selected.body.position.toArray()'),
      size = await run('viewer.state.selected.size ?? 1'),
      dist = `viewer.flight.pos.distanceTo(viewer.state.selected.body.position)`
    await face(JSON.stringify([at[0], at[1], at[2] + 160]), JSON.stringify(at))
    await wait(400)
    const d = await least(dist, 2500, true)
    ok(
      `a node is solid, even fast and straight on (nearest ${d.toFixed(1)}, size ${size})`,
      d > 5 && (await run('viewer.flight.pos.length() < 1e6')),
    )
    await go('?order=earth&view=overview&still')
    await until('viewer.space.earth.ready && viewer.space.earth.k > 0.9', 9000)
    await until(idle)
    const len = 'viewer.flight.pos.length()',
      land = await run(
        '(c => c.at.toArray())([...viewer.space.states.values()].find(s => s.id === "DE" || s.id === "de"))',
      ),
      l = Math.hypot(...land),
      up = (q) => JSON.stringify(land.map((x) => (x / l) * q))
    await face(up(13200), up(0.001))
    await wait(400)
    const e = await least(len, 4500, true)
    ok(`the earth is solid over land (nearest ${Math.round(e)} of 11945)`, e > 11940 && e < 12700)
    const sea = await run('viewer.flight.pos.clone().set(-0.2, -0.75, 0.6).toArray()')
    await face(JSON.stringify(sea.map((x) => x * 13200)), JSON.stringify([0, 0, 0.001]))
    await wait(400)
    const s = await least(len, 6000, true)
    ok(`the floor of the sea as well (nearest ${Math.round(s)} of 11370)`, s > 11365)
    await go('?at=central&still')
    await until(idle)
    await until('viewer.town.city.towers?.length > 0')
    const tower = await run(
        '(t => [t.c.x, Math.min(t.y, t.y + t.h) + Math.abs(t.h) / 2, t.c.z, ' +
          't.wide])([...viewer.town.city.towers].sort((a, b) => Math.hypot(b.c.x, ' +
          'b.c.z) - Math.hypot(a.c.x, a.c.z))[0])',
      ),
      home = await run('viewer.town.at.toArray()')
    const h = Math.hypot(tower[0], tower[2]),
      k = (h + 260) / h,
      near =
        'Math.hypot(viewer.flight.pos.x - (' +
        (home[0] + tower[0]) +
        '), viewer.flight.pos.z - (' +
        (home[2] + tower[2]) +
        '))'
    await face(
      JSON.stringify([home[0] + tower[0] * k, home[1] + tower[1], home[2] + tower[2] * k]),
      JSON.stringify([home[0] + tower[0], home[1] + tower[1], home[2] + tower[2]]),
    )
    await wait(400)
    const w = await least(near, 3500, true)
    ok(
      `a tower is solid (nearest ${w.toFixed(1)}, wall at ${tower[3].toFixed(1)})`,
      w >= tower[3] * 0.98,
    )
  },
  async design() {
    await go('?design=look&still')
    await until('viewer.flight.orbit')
    await click(Q('#studio .forms button:nth-child(2)'))
    ok(
      'another form, visible at once',
      await run('viewer.mine.doc.attrs.form === "cube" && !!viewer.mine.body'),
    )
    await click(Q('#studio .tabs button[value="show"]'))
    await click(Q('#studio .add button'))
    await click(Q('#studio .parts li.open input'))
    await run(`${Q('#studio .parts li.open input')}.select()`)
    await text('Laden')
    ok(
      'a service',
      await run(
        'viewer.mine.doc.children.some(c => c.tag === "service" && c.attrs.name === "Laden")',
      ),
    )
    await run(`(s => { s.value = 'me'; s.onchange(); })(${Q('#studio .parts li.open select')})`)
    await click(Q('#others'))
    ok(
      'others do not see it',
      await run('viewer.mine.body.children[2].children[0].children.length === 0'),
    )
    await click(Q('#others'))
    await click(Q('#studio .tabs button[value="text"]'))
    const t = Q('#studio textarea')
    await run(`(t => { t.value = '<node name="Neu" color="rot"/>'; t.oninput(); })(${t})`)
    ok(
      'mistake with line, picture stays',
      /Zeile 1.*Farbe/.test(await run(`${Q('.note')}.textContent`)) &&
        (await run('viewer.mine.name !== "Neu"')),
    )
    await run(
      `(t => { t.value = '<node name="Neu" material="metal">\\n<ring r="4"/>\\n<link name="NAS" show="me"/>\\n</node>'; t.oninput(); })(${t})`,
    )
    ok(
      'text becomes the node',
      await run('viewer.mine.name === "Neu" && viewer.mine.doc.children.length === 2'),
    )
    await click(Q('#publish'))
    if (await run("!!document.querySelector('#public-preview .main')")) {
      ok('public preview still private', await run('!viewer.design.me.online'))
      await agree()
    }
    ok('visible', await until('viewer.design.me.online && !viewer.design.dirty'))
    ok(
      'NAS stayed at home',
      await run(
        'fetch("world.json").then(r => r.json()).then(w => { const n = ' +
          'w.nodes.find(n => n.own); return n.title === "Neu" && ' +
          '!n.text.includes("NAS") && w.me.text.includes("NAS"); })',
      ),
    )
    await click(Q('#vanish'))
    ok('invisible again', await until('!viewer.design.me.online'))
    await click(Q('#studio .x'))
    ok('closed, free flight', await run(`${Q('#studio')}.hidden && !viewer.flight.orbit`))
  },
  async build() {
    // Changes by an AI client appear while the owner is watching.
    await go('?still&design=text')
    await until('viewer.flight.orbit')
    const draft = (t) =>
      run(
        `fetch('draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: ${JSON.stringify(t)}, from: 'ai' }) }).then(r => r.status)`,
      )
    const p = await run('viewer.flight.pos.toArray().map(Math.round).join()')
    ok(
      'the server takes a draft',
      (await draft(
        '<node name="Von der KI" form="cube"><box id="a" at="4 1 0" size="2 2 2"><on ' +
          'event="touch"><set color="#00ff00" at="0 5 0" time="0"/></on></box></node>',
      )) === 200,
    )
    ok(
      'it shows at once, nobody has moved',
      (await until(
        'viewer.mine.name === "Von der KI" && viewer.mine.body.userData.built.parts.length === 1',
      )) &&
        (await run(`Math.hypot(...viewer.flight.pos.toArray().map((v, i) => v - [${p}][i])) < 8`)),
    ) // The orbit settles within two or three units.
    ok(
      'and stands in the open text',
      await run(`${Q('#studio textarea')}.value.includes('Von der KI')`),
    )
    ok(
      'others do not get it',
      await run(
        'fetch("world.json").then(r => r.json()).then(w => w.me.draft.includes("KI") && !w.nodes.some(n => n.text?.includes("KI")))',
      ),
    )
    await click(Q('#studio .x'))
    await go('?still')
    await click(Q('#home')) // The program starts with the earth.
    await until('!!viewer.mine.body?.userData.built && ' + idle, 9000)
    await wait(600)
    const at = await run(
      `(() => { const v = viewer.mine.body.userData.built.parts[0].o.getWorldPosition(viewer.flight.pos.clone()).project(viewer.stage.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; })()`,
    )
    await mouse('mousePressed', ...at)
    await mouse('mouseReleased', ...at)
    ok(
      'touching a part changes it',
      await until('viewer.mine.body.userData.built.parts[0].at.y === 5'),
    )
    ok('and leaves the node chosen', await run('viewer.state.selected === viewer.mine'))
    await run(
      '[...document.querySelectorAll("#card footer button")].find(b => b.textContent === "Quelltext").click()',
    )
    ok(
      'everybody can read the source',
      await run(`${Q('#source')}.open && ${Q('#source pre')}.textContent.includes('<box id="a"')`),
    )
    await run(`${Q('#source')}.close()`)
  },
  async ai() {
    // The owner's side of the workshop: patterns, diary, watching, proposal and versions.
    await go('?still&design=ai')
    await until('viewer.flight.orbit')
    const said = (s) => run(`${Q('.ai-' + s)}.textContent`)
    await run(
      `(async () => { const c = document.createElement('canvas'); c.width = 3000; c.height = 1500; const g = c.getContext('2d'); g.fillStyle = '#ffb765'; g.fillRect(200, 200, 900, 900); const t = new DataTransfer(); t.items.add(new File([await new Promise(d => c.toBlob(d, 'image/png'))], 'So soll es.png', { type: 'image/png' })); document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: t })); })()`,
    )
    ok(
      'a picture dropped in becomes a pattern, made smaller',
      await until(
        `${Q('.tray img')}?.naturalWidth === 2048 && viewer.design.me.references.some(f => f.name.startsWith('So soll es'))`,
      ),
    )
    ok(
      'and is no file of the node',
      await run('!viewer.design.me.files.some(f => f.name.startsWith("So soll es"))'),
    )
    await click(Q('.ai-diary textarea'))
    await run(`${Q('.ai-diary textarea')}.select()`)
    await text('Ruhige Farben')
    ok(
      'the diary is kept',
      await until('fetch("ai").then(r => r.json()).then(s => s.wishes === "Ruhige Farben")'),
    )
    if (!process.env.N0_CHANNEL) return console.log('     without N0_CHANNEL: the AI is left out')
    const ai = await connect(['--test', '--port', new URL(base).port], { name: 'claude-code' })
    const seen = await ai.call('overview')
    ok('the AI reads it', seen.text.includes('Ruhige Farben') && seen.text.includes('So soll es'))
    await ai.call('edit', {
      text: '<node name="Von der KI" form="cube"/>',
      note: 'Würfel',
      view: 'none',
    })
    ok('what it builds shows at once', await until('viewer.mine.name === "Von der KI"'))
    ok('the program says who builds', /Claude Code baut gerade/.test(await said('head')))
    await click(Q('#studio .x'))
    ok(
      'also beside the closed panel',
      await run(`!${Q('#work')}.hidden && /baut gerade/.test(${Q('#work')}.textContent)`),
    )
    await ai.call('edit', {
      changes: [{ do: 'insert', code: '<ball id="b" r="1" at="4 0 0"/>' }],
      note: 'Kugel',
      view: 'none',
    })
    await ai.call('propose', { summary: 'Ein Würfel mit Kugel' })
    ok(
      'a proposal calls the owner',
      await until(`/Vorschlag ansehen/.test(${Q('#work')}.textContent)`),
    )
    await click(Q('#work'))
    ok(
      'with picture and words',
      (await until(`${Q('.ai-news img')}?.naturalWidth === 1024`)) &&
        /Ein Würfel mit Kugel/.test(await said('news')),
    )
    ok(
      'nobody else sees it yet',
      await run(
        'fetch("world.json").then(r => r.json()).then(w => !w.nodes.some(n => n.text?.includes("Von der KI")))',
      ),
    )
    await click(Q('#publish'))
    if (await run("!!document.querySelector('#public-preview .main')")) {
      ok('public preview still private', await run('!viewer.design.me.online'))
      await agree()
    }
    ok(
      'owner confirmation shows it',
      (await until('viewer.design.me.online && !viewer.design.dirty')) &&
        (await run(
          'fetch("world.json").then(r => r.json()).then(w => w.nodes.some(n => n.own && n.text.includes("Von der KI")))',
        )),
    )
    ok('then the proposal is done', await until(`${Q('.ai-news')}.hidden`))
    await run(
      `[...document.querySelectorAll('.ai-past button')].find(b => /^Würfel/.test(b.textContent)).click()`,
    )
    ok(
      'back to an earlier version',
      await until(
        'viewer.mine.name === "Von der KI" && viewer.mine.doc.children.length === 0 && viewer.design.dirty',
      ),
    )
    ai.close()
    await run(
      `fetch('remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reference: true, name: viewer.design.me.references.find(f => f.name.startsWith('So soll es')).name }) })`,
    )
    ok('and the pattern goes when he wants', await until(`!${Q('.tray')}`))
  },
  async place() {
    await go('?still&design=text')
    await run(
      `(t => { t.value = '<node name="Haus"><place id="innen" name="Innen" size="20"><ball r="1"/><place id="tief" name="Tief" size="12"/></place><ball id="tuer" r="1" at="4 1 0" to="#innen"/></node>'; t.oninput(); })(${Q('#studio textarea')})`,
    )
    await wait(500)
    await click(Q('#studio .x'))
    await go('?')
    await click(Q('#home'))
    await until('!!viewer.mine.body?.userData.built && !viewer.flight.trip', 9000)
    await wait(600)
    const at = await run(
      `(() => { const v = viewer.mine.body.userData.built.parts[0].o.getWorldPosition(viewer.flight.pos.clone()).project(viewer.stage.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; })()`,
    )
    await mouse('mouseMoved', ...at, { button: 'none', buttons: 0 })
    ok(
      'a door says where it leads',
      await until(`!${Q('#tip')}.hidden && ${Q('#tip')}.textContent === 'Innen'`, 1500),
    )
    await mouse('mousePressed', ...at)
    await mouse('mouseReleased', ...at)
    ok('through it into the room', await until('viewer.inside?.id === "innen"'))
    ok(
      'with an address of its own',
      (await run('!location.hash && history.state.at.endsWith("/innen")')) &&
        /\/innen$/.test(await run(`${Q('#address')}.value`)),
    )
    ok(
      'arrived inside, not in the middle',
      await run('(d => d > 60 && d < 200)(viewer.flight.pos.length())'),
    )
    await wait(500)
    await run('viewer.enter(viewer.mine, "tief")')
    ok('a room in a room', await until('viewer.inside?.id === "tief"'))
    await wait(500)
    await run('history.back()')
    ok('back leads to the first', await until('viewer.inside?.id === "innen"'))
    await wait(500)
    await run('viewer.flight.pos.set(0, 0, 500)')
    ok('flying out of the hull leads outside', await until('!viewer.inside'))
    ok(
      'in front of the node',
      await run(
        'viewer.state.selected === viewer.mine && viewer.flight.pos.distanceTo(viewer.mine.goal) < 400',
      ),
    )
    await wait(500)
    await run('viewer.enter(viewer.mine, "innen")')
    await until('!!viewer.inside')
    await wait(500)
    await key('Escape')
    ok('Escape too', await until('!viewer.inside'))
    const h = await run('viewer.mine.key')
    await send('Page.navigate', { url: 'about:blank' })
    await go('#' + h + '/innen')
    ok('the address leads straight in', await until('viewer.inside?.id === "innen"', 9000))
  },
  async settings() {
    await go('?at=x40&still')
    await run('localStorage.removeItem("cyberspace-prefs")')
    await go('?at=x40&still')
    await until(idle)
    await run('viewer.settings.open("flight")')
    ok('settings open, space stays', await until(`${Q('#settings')}.classList.contains('on')`))
    const tab = (n) =>
        click(
          `[...document.querySelectorAll('#settings nav button')].find(b => b.textContent === '${n}')`,
        ),
      slide = async (n, to) => {
        const s = `[...document.querySelectorAll('.range')].find(r => r.textContent.startsWith('${n}')).querySelector('input')`,
          [x, y, w] = await run(`(r => [r.x, r.y + 17, r.width])(${s}.getBoundingClientRect())`)
        await mouse('mousePressed', x + w / 2, y)
        await mouse('mouseMoved', x + w * to, y)
        await mouse('mouseReleased', x + w * to, y)
        await wait(100)
      }
    await slide('Tempo', 0.95)
    ok('faster', await run('viewer.prefs.speed > 3'))
    await tab('Bild')
    await wait(700)
    await slide('Blickwinkel', 0.9)
    ok('wider view at once', await run('viewer.prefs.fov > 80'))
    await tab('Tasten')
    await wait(700)
    const slot = (a, i) =>
      `document.querySelector('[data-action=${a}] .slot:nth-of-type(${i + 2})')`
    await click(slot('up', 0))
    await key('KeyG')
    ok('a new key by pressing it', await run('viewer.prefs.keys.up[0] === "KeyG"'))
    await click(slot('up', 0))
    await click(Q('.cap[data-code="KeyT"]'))
    ok('a new key on the board', await run('viewer.prefs.keys.up[0] === "KeyT"'))
    await click(slot('down', 0))
    await key('KeyW')
    ok(
      'a taken key changes its owner',
      await run(
        'viewer.prefs.keys.down[0] === "KeyW" && !viewer.prefs.keys.forward.includes("KeyW")',
      ),
    )
    await click(slot('fast', 0))
    await key('ControlLeft')
    ok(
      'Ctrl is refused, it would close the tab',
      await run(
        '!!viewer.settings.listening && /Strg/.test(document.querySelector("#say").textContent)',
      ),
    )
    await key('Escape')
    ok(
      'Esc only ends the choice',
      await run('viewer.settings.active && !viewer.settings.listening'),
    )
    await key('KeyP')
    ok('P closes', await until(`${Q('#settings')}.hidden`))
    const y = await run('viewer.flight.pos.y')
    await key('KeyT', 600)
    ok('the new key flies', (await run('viewer.flight.pos.y')) > y + 1)
    await go('?at=x40&still')
    ok(
      'all kept after a new start',
      await run('viewer.prefs.keys.up[0] === "KeyT" && viewer.prefs.fov > 80'),
    )
    await key('KeyP')
    await tab('Tasten')
    await click(Q('#settings footer button'))
    ok(
      'reset only this section',
      await run('viewer.prefs.keys.up[0] === "Space" && viewer.prefs.fov > 80'),
    )
    await run('localStorage.removeItem("cyberspace-prefs")')
  },
  async orders() {
    await go('?order=address&at=x7&still')
    const first = await run('viewer.space.examples[7].goal.toArray()')
    for (const o of ['domain', 'earth', 'free', 'address']) {
      await click(Q(`#orders button[value="${o}"]`))
      ok(`order ${o}`, await until(`viewer.space.order === "${o}" && viewer.space.T >= 1`, 6000))
    }
    ok(
      'a node returns to the same spot',
      await run(
        `viewer.space.examples[7].goal.distanceTo(viewer.flight.pos.clone().fromArray(${JSON.stringify(first)})) < 0.01`,
      ),
    )
    await click(Q('#more'))
    await click(Q('[data-key="example"]'))
    ok(
      'example net off: only real nodes',
      (await until('viewer.space.shown < 0.02')) &&
        (await run('viewer.space.near(viewer.flight.pos, 5, 1e9).every(c => c.n.real)')),
    )
    await click(Q('[data-key="example"]'))
    await wait(1500)
    const fps = await run('viewer.stats.fps')
    ok(`fluid (${Math.round(fps)} pictures per second)`, fps > 50)
  },
}
try {
  await send('Runtime.enable')
  await send('Page.enable')
  for (const p of parts.length ? parts : Object.keys(PARTS)) {
    console.log('·', p)
    await PARTS[p]()
  }
} catch (e) {
  console.log('FAIL', e.message)
  bad++
}
for (const p of new Set(problems)) {
  console.log('PROBLEM', p.slice(0, 500))
  bad++
}
await send('Browser.close').catch(() => {})
ws.close()
chrome.kill()
console.log(bad ? `${bad} failed` : 'viewer: all passed')
process.exit(bad ? 1 : 0)

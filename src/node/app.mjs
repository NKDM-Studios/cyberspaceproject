// Dispatch the packaged program to its desktop, network or workshop entry point.
// The executable starts here. Keep identity files out of the bundled resources.
import { t as trText } from '../viewer/words.js'
// Entry point of the packaged single-file program, built by tools/pack.mjs. From a source checkout,
// use start.cmd or start.sh.
//   cyberspace                        starts the node and opens it, like start.cmd;
//                                     a second start opens the running one
//   cyberspace --name "Living room"   for computers without a screen: visible at once, no window
//   cyberspace --stop                 stops the node of this computer
//   cyberspace --mcp                  MCP server for the owner's AI over standard input and output
//   further: --dir <folder>  --port <n>  --no-open  --no-lan  --licenses
//            --lan (home network without asking, other devices may look in)
// --version prints the version numbers of this file. --serve, --core and --update-worker are how
// the program starts its own parts. --update-install and --updates <minutes> belong to a system
// service, see docs/UPDATES.md.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { zipGuard } from './self.mjs'

const args = process.argv.slice(2),
  has = (name) => args.includes(name),
  without = (...names) => args.filter((a) => !names.includes(a))
const be = (...rest) => {
  process.argv = [process.execPath, process.execPath, ...rest]
}
zipGuard(args)
if (has('--personal-worker')) {
  await (await import('./personal.mjs')).worker()
} else if (has('--backup') || has('--restore')) {
  await (await import('./move.mjs')).moveCLI(args)
} else if (has('--core')) {
  be(...without('--core'))
  await import('./net/node.mjs')
} else if (has('--mcp')) {
  be(...without('--mcp'))
  await import('./mcp.mjs')
} else if (has('--serve')) {
  be(...without('--serve'))
  await import('./serve.mjs')
} else if (has('--update-worker')) {
  await (
    await import('../update/desktop.mjs')
  ).worker((await import('../update/source.mjs')).source)
  process.exit(0)
} else if (has('--update-install')) {
  // Run by the service manager ahead of each start. A failure must never prevent the start.
  const value = (name) => args[args.indexOf(name) + 1],
    say = (text) => console.log('updates: ' + text)
  try {
    const { source, served } = await import('../update/source.mjs')
    if (served)
      await (
        await import('../update/service.mjs')
      ).install(
        { program: value('--program'), state: value('--state'), mark: value('--mark') },
        source,
        say,
      )
  } catch (e) {
    say('nothing changed, ' + e.message)
  }
  process.exit(0)
} else if (has('--version')) {
  const { config } = await import('../update/source.mjs'),
    { productVersion } = await import('./self.mjs')
  console.log(JSON.stringify({ ...config, name: productVersion }))
} else if (has('--licenses')) {
  const files = ['../../LICENSE', '../viewer/vendor/three/LICENSE', '../../LICENSE-node.txt'].map(
    (f) => path.join(import.meta.dirname, f),
  )
  console.log(
    files
      .filter((f) => fs.existsSync(f))
      .map((f) => fs.readFileSync(f, 'utf8'))
      .join('\n----------------\n'),
  )
} else if (has('--help')) console.log(trText('app.cyberspaceNameNAMEDirFOLDER'))
else if (has('--stop')) {
  const { running, testing } = await import('./lock.mjs'),
    at = await running(testing(has('--test'), args[args.indexOf('--port') + 1]))
  if (!at) console.log(trText('app.noNodeIsRunningOn'))
  else if (at.busy) {
    console.log(trText('app.noResponseFromTheNode'))
    process.exitCode = 1
  } else {
    const host = `127.0.0.1:${at.port}`,
      ended = await new Promise((done) => {
        const r = http.request(
          {
            host: '127.0.0.1',
            port: at.port,
            path: '/stop',
            method: 'POST',
            headers: {
              Host: host,
              Origin: 'http://' + host,
              'Content-Type': 'application/json',
              'Content-Length': 2,
            },
          },
          (res) => {
            res.resume()
            done(res.statusCode === 200)
          },
        )
        r.on('error', () => done(false))
        r.end('{}')
      })
    console.log(ended ? trText('app.nodeStopped') : trText('app.noResponseFromTheNode'))
    process.exitCode = ended ? 0 : 1
  }
} else {
  // Without --name or --lan, --ask is passed: the program asks before anything leaves this
  // computer.
  const quiet = has('--no-open') || has('--name') || has('--open'),
    told = has('--name') || has('--lan'),
    closed = has('--no-lan') || has('--lan') || has('--test')
  be(
    ...without('--no-open', '--no-lan'),
    ...(quiet ? [] : ['--open']),
    ...(told ? (closed ? [] : ['--lan']) : ['--ask']),
  )
  await import('./serve.mjs')
}

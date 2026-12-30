// Bridge an AI client's standard input and output to the local workshop.
// The program or an MCP client starts this process. Keep diagnostics off the protocol stream.
import { t as trText } from '../viewer/words.js'
// MCP server for the owner's AI over standard input and output, one JSON message per line. It keeps
// no state of its own: every call goes to the program running on this computer, with the token from
// its private folder. If no program is running, it starts one.
//   node src/node/mcp.mjs      as a program for Claude Code, Codex and any other MCP client
//   node src/node/mcp.mjs --test --port 7420 --dir _temp/x      for tests, with its own N0_CHANNEL
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { running, testing } from './lock.mjs'
import { TOOLS, INSTRUCTIONS } from './tools.mjs'
import { command, packed, productVersion } from './self.mjs'

const { values: opt } = parseArgs({
  options: {
    port: { type: 'string', default: '7300' },
    dir: { type: 'string' },
    test: { type: 'boolean' },
  },
  strict: false,
})
const port = +opt.port,
  test = testing(opt.test, port),
  VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
let client = trText('assist.ai'),
  starting = null

function ask(at, name, args) {
  return new Promise((done, fail) => {
    let token
    try {
      token = fs.readFileSync(path.join(at.dir, 'workshop.token'), 'utf8').trim()
    } catch {
      return fail(new Error(trText('mcp.cannotReadTheKeyIn', { v0: at.dir })))
    }
    const text = JSON.stringify(args ?? {}),
      req = http.request(
        {
          host: '127.0.0.1',
          port: at.port,
          path: '/tool/' + encodeURIComponent(name),
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(text),
            'X-Workshop': token,
            'X-Client': encodeURIComponent(client),
          },
        },
        async (res) => {
          try {
            const parts = []
            for await (const c of res) parts.push(c)
            if (res.statusCode === 413) throw new Error(trText('mcp.imageTooLargeSelectReference'))
            if (res.statusCode !== 200)
              throw new Error(trText('mcp.requestRefusedRestartTheProgram', { v0: res.statusCode }))
            done(JSON.parse(Buffer.concat(parts).toString('utf8')))
          } catch (e) {
            fail(e)
          }
        },
      )
    req.on('error', fail)
    req.end(text)
  })
}
const answers = (p) =>
  new Promise((done) => {
    const r = http.get(
      { host: '127.0.0.1', port: p, path: '/world.json', timeout: 2000 },
      (res) => {
        res.resume()
        done(res.statusCode === 200)
      },
    )
    r.on('error', () => done(false))
    r.on('timeout', () => {
      r.destroy()
      done(false)
    })
  })
async function start() {
  // Started like the start file, but without opening a window.
  let ended = false
  const [exe, ...first] = command('serve'),
    child = spawn(
      exe,
      [
        ...first,
        '--port',
        String(port),
        ...(opt.dir ? ['--dir', opt.dir] : []),
        ...(test ? ['--test'] : []),
        ...(packed ? ['--ask'] : test ? [] : ['--lan']),
      ],
      { detached: true, stdio: 'ignore', windowsHide: true },
    )
  child.on('exit', () => {
    ended = true
  })
  child.on('error', () => {
    ended = true
  })
  child.unref()
  for (let i = 0; i < 60; i++) {
    await pause(200)
    const at = await running(test)
    if (at && (await answers(at.port))) return at
    if (ended && !at) break
  }
  throw new Error(
    (await answers(port))
      ? trText('mcp.anOlderVersionIsRunning', { v0: port })
      : trText('mcp.couldNotStartTheProgram', { v0: port }),
  )
}
async function call(name, args) {
  const at =
    (await running(test)) ??
    (await (starting ??= start().finally(() => {
      starting = null
    })))
  try {
    return await ask(at, name, args)
  } catch (e) {
    if (e.code !== 'ECONNREFUSED' && e.code !== 'ECONNRESET') throw e
    await pause(1200)
    return ask((await running(test)) ?? (await start()), name, args)
  } // it has just been restarted
}

const ANSWERS = {
  initialize(p) {
    const n = p?.clientInfo?.title || p?.clientInfo?.name || trText('assist.ai')
    client = (
      {
        'claude-code': 'Claude Code',
        'claude-ai': 'Claude',
        'codex-mcp-client': 'Codex',
        codex: 'Codex',
      }[n] ?? String(n)
    ).slice(0, 40)
    return {
      protocolVersion: VERSIONS.includes(p?.protocolVersion) ? p.protocolVersion : VERSIONS.at(-1),
      capabilities: { tools: {} },
      serverInfo: { name: 'cyberspace', title: 'Cyberspace', version: productVersion },
      instructions: INSTRUCTIONS,
    }
  },
  ping: () => ({}),
  'tools/list': () => ({ tools: TOOLS }),
  async 'tools/call'(p) {
    if (!TOOLS.some((t) => t.name === p?.name))
      throw Object.assign(
        new Error(
          trText('mcp.unknownToolAvailableTools', {
            v0: p?.name,
            v1: TOOLS.map((t) => t.name).join(', '),
          }),
        ),
        { code: -32602 },
      )
    if (p.name === 'add_file' && Object.hasOwn(p.arguments ?? {}, 'path'))
      return {
        content: [{ type: 'text', text: trText('workshop.localPathsBlocked') }],
        isError: true,
      }
    try {
      const r = await call(p.name, p.arguments)
      return {
        content: [
          { type: 'text', text: r.text },
          ...r.images.map((i) => ({ type: 'image', data: i.data, mimeType: i.mime })),
        ],
        isError: r.error,
      }
    } catch (e) {
      return { content: [{ type: 'text', text: e.message }], isError: true }
    }
  },
}
const say = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
let open = 0,
  over = false
const leave = () => {
  if (over && !open) process.exit(0)
}
createInterface({ input: process.stdin })
  .on('line', async (line) => {
    if (!line.trim()) return
    let m
    try {
      m = JSON.parse(line)
    } catch {
      return say({ id: null, error: { code: -32700, message: trText('mcp.notJSON') } })
    }
    if (typeof m?.method !== 'string' || m.id === undefined) {
      if (m?.id === undefined && typeof m?.method === 'string') return
      if (m?.result === undefined && m?.error === undefined)
        say({ id: m?.id ?? null, error: { code: -32600, message: trText('mcp.notARequest') } })
      return
    } // notifications get no response
    const f = Object.hasOwn(ANSWERS, m.method) ? ANSWERS[m.method] : null
    if (!f)
      return say({
        id: m.id,
        error: { code: -32601, message: trText('mcp.unknownMethod', { v0: m.method }) },
      })
    open++
    try {
      say({ id: m.id, result: await f(m.params) })
    } catch (e) {
      say({ id: m.id, error: { code: e.code ?? -32603, message: e.message } })
    }
    open--
    leave()
  })
  .on('close', () => {
    over = true
    leave()
  })

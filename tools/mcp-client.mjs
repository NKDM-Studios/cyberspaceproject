// Small MCP client for tools/mcp-call.mjs and tools/test-mcp.mjs. It starts the server as
// Claude Code or Codex do and talks to it over standard input and output.
import { spawn } from 'node:child_process'
import path from 'node:path'

export async function connect(
  options = [],
  {
    env,
    name = 'mcp-call',
    version = '2025-06-18',
    program = [
      process.execPath,
      '--no-warnings',
      path.join(import.meta.dirname, '..', 'src', 'node', 'mcp.mjs'),
    ],
    bare = false,
  } = {},
) {
  // `program` runs the packaged file instead; `bare` passes only the given environment.
  const [exe, ...first] = program,
    child = spawn(exe, [...first, ...options], {
      stdio: ['pipe', 'pipe', 'inherit'],
      env: bare ? env : { ...process.env, ...env },
      windowsHide: true,
    })
  const waiting = new Map()
  let n = 0,
    rest = ''
  child.stdout.setEncoding('utf8').on('data', (d) => {
    rest += d
    for (let i; (i = rest.indexOf('\n')) >= 0; rest = rest.slice(i + 1)) {
      const m = JSON.parse(rest.slice(0, i))
      waiting.get(m.id)?.(m)
      waiting.delete(m.id)
    }
  })
  child.on('exit', () => {
    for (const f of waiting.values()) f({ error: { message: 'The server ended' } })
  })
  const raw = (method, params) =>
    new Promise((done) => {
      const id = ++n
      waiting.set(id, done)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  const request = async (method, params) => {
    const m = await raw(method, params)
    if (m.error) throw new Error(m.error.message)
    return m.result
  }
  const hello = await request('initialize', {
    protocolVersion: version,
    capabilities: {},
    clientInfo: { name, version: '1' },
  })
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  return {
    hello,
    raw,
    request,
    child,
    async call(tool, args = {}) {
      const t = performance.now(),
        r = await request('tools/call', { name: tool, arguments: args })
      return {
        text: r.content
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('\n'),
        images: r.content
          .filter((c) => c.type === 'image')
          .map((c) => ({ data: Buffer.from(c.data, 'base64'), mime: c.mimeType })),
        error: !!r.isError,
        ms: Math.round(performance.now() - t),
      }
    },
    close() {
      child.stdin.end()
    },
  }
}

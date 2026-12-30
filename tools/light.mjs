// Local server for the standalone visual test tools/light.html, on 127.0.0.1:17650.
// No node, discovery, network assets or project files beyond the listed ones.
//   node tools/light.mjs
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
const files = [
  'tools/light.html',
  'tools/light.js',
  'src/viewer/avatar.js',
  'src/viewer/vendor/three/three.module.js',
  'src/viewer/vendor/three/three.core.js',
]
const host = '127.0.0.1:17650'
createServer(async (req, res) => {
  const name = req.url === '/' ? 'tools/light.html' : req.url.slice(1)
  if (req.method !== 'GET' || req.headers.host !== host || !files.includes(name))
    return res.writeHead(404).end()
  try {
    const body = await readFile(new URL('../' + name, import.meta.url))
    res
      .writeHead(200, {
        'Content-Type':
          (name.endsWith('.html') ? 'text/html' : 'text/javascript') + ';charset=UTF-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'self';style-src 'self' 'unsafe-inline';img-src data:;frame-ancestors 'none'",
      })
      .end(body)
  } catch {
    res.writeHead(404).end()
  }
}).listen(17650, '127.0.0.1', () => console.log('http://' + host + '/'))

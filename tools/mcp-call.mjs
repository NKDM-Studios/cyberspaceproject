// Calls one workshop tool as an AI client does and saves the returned pictures.
//   node tools/mcp-call.mjs <tool> ['{"json":"…"}' | file.json] [--out folder]
//        [--test --port 7420]
// In a .json file, a value "@name.txt" is replaced by the content of that file next to it,
// which is useful for code and long texts.
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { connect } from './mcp-client.mjs'

const {
  values: opt,
  positionals: [tool, given],
} = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: path.join(import.meta.dirname, '..', '_temp', 'mcp') },
    test: { type: 'boolean' },
    port: { type: 'string' },
    dir: { type: 'string' },
    as: { type: 'string', default: 'mcp-call' },
  },
})
if (!tool) {
  console.error('node tools/mcp-call.mjs <tool> [json or file.json]')
  process.exit(1)
}
let args = {}
if (given) {
  const file = /\.json$/i.test(given) && !given.trim().startsWith('{'),
    text = file ? fs.readFileSync(given, 'utf8') : given
  args = JSON.parse(text, (k, v) =>
    file &&
    typeof v === 'string' &&
    /^@[\w.-]+$/.test(v) &&
    fs.existsSync(path.join(path.dirname(given), v.slice(1)))
      ? fs.readFileSync(path.join(path.dirname(given), v.slice(1)), 'utf8')
      : v,
  )
}
const c = await connect(
  [
    ...(opt.test ? ['--test'] : []),
    ...(opt.port ? ['--port', opt.port] : []),
    ...(opt.dir ? ['--dir', opt.dir] : []),
  ],
  { name: opt.as },
)
const r = await c.call(tool, args)
console.log(r.text)
fs.mkdirSync(opt.out, { recursive: true })
r.images.forEach((image, i) => {
  const f = path.join(
    opt.out,
    `${tool}-${new Date().toISOString().slice(11, 23).replace(/\D/g, '')}${r.images.length > 1 ? '-' + (i + 1) : ''}.${image.mime.split('/')[1].replace('jpeg', 'jpg')}`,
  )
  fs.writeFileSync(f, image.data)
  console.log(`${f}  ${Math.round(image.data.length / 1000)} KB`)
})
console.log(`${r.error ? 'error, ' : ''}${r.ms} ms`)
c.close()
process.exitCode = r.error ? 1 : 0

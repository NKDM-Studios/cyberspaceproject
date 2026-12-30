// Update source and trust anchor. source.json holds only public values: the mirror address, the
// publisher's public keys and the version numbers of this build. While mirror and root are empty
// there are no updates: nothing is requested or shown. The file is packaged: a program can only
// update itself if these values were part of its build.
import fs from 'node:fs'
import path from 'node:path'

export const config = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, 'source.json'), 'utf8'),
)
const inside = /^http:\/\/127\.0\.0\.1:/.test(config.mirror)
// Tests that must stay on this computer (N0_ONLY) never ask a mirror outside of it.
const known = !!(config.mirror && config.root)
export const entered = known && (!process.env.N0_ONLY || inside)
// A service names --updates itself. It may ask although the node keeps out of its local network.
export const served = known && (process.env.N0_ONLY !== 'loopback' || inside)
export const source = {
  root: config.root,
  versions: config.versions,
  mirror: config.mirror + '/' + process.platform + '-' + process.arch,
}

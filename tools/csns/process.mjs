// Runs one meeting point as its own process, for tests on this computer. A fresh test-only
// identity is received over the private parent pipe, and nothing is written to disk.
import { createPrivateKey } from 'node:crypto'
import { startPoint } from '../../src/node/csns/meet.mjs'
import { adapterPoint } from './adapter.mjs'

const loopback = (url) => /^http:\/\/127\.0\.0\.1:17(?:4[89]|2[0-3])\d$/.test(url)
const valid = (p) =>
  Number.isInteger(p) && ((p >= 17480 && p <= 17499) || (p >= 17200 && p <= 17239))
process.on('disconnect', () => process.exit())
process.once('message', async ({ worker, port, identity, peer }) => {
  if (!valid(port) || (peer && !loopback(peer.url))) throw Error('Only local test endpoints')
  const privateKey = createPrivateKey({
    key: Buffer.from(identity, 'base64'),
    format: 'der',
    type: 'pkcs8',
  })
  const p = await (worker ? await adapterPoint() : startPoint)({ port, privateKey })
  if (peer) p.addPeer(peer)
  process.send(p.info)
})

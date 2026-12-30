// An authenticated point can delay only reconnects to itself. A raised limit is rechecked after
// five minutes. A time in a signed pause notice must be a plausible first day of a month.
import { validSignature } from './cards.mjs'

import { waitTime } from './backoff.mjs'
export function paused(message, key, nonce) {
  if (
    message?.type !== 'pause' ||
    message.reason !== 'monthly-limit' ||
    message.key !== key ||
    !nonce ||
    message.nonce !== nonce ||
    !validSignature(message)
  )
    return 0
  return waitTime(message.until)
}

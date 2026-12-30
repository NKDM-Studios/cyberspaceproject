# Network protocol

How two visible nodes meet on a home network. Code: [node.mjs](../src/node/net/node.mjs), [protocol.mjs](../src/node/net/protocol.mjs), [discovery.mjs](../src/node/net/discovery.mjs).

| Step | Exchange | Check by the receiver |
| --- | --- | --- |
| 1 | Signed UDP multicast call: channel, public key, HTTP port, time, beacon hash, random challenge | Right channel, recent |
| 2 | Direct reply with the challenge and a signed beacon | Challenge open, signatures valid, keys match |
| 3 | HTTP: `/space` (description), `/files/<name>` (assets) | Digest, format and size |

**Beacon:** JSON, version 0, at most 4,096 bytes: Ed25519 public key, sequence number, expiry, title, appearance, and size and BLAKE3 digest of the description. The signature covers canonical UTF-8 JSON with sorted keys. Expired, older and conflicting beacons are rejected.

**No inbound connection:** a node introduces itself with a signed `POST /hello`. The neighbour passes this on through `/met` and `/met/<key>/space`.

**Withdrawal:** a signed message with a higher sequence number removes older cards. It stays available for a little over 90 days.

**Meeting points:** connect nodes beyond the home network. They keep up to 2,000 signed cards for at most 90 days, without room files or drafts.

**Limits:** descriptions are public and travel over HTTP on the local network. A signature proves the key, not the person. Copies already saved cannot be recalled.

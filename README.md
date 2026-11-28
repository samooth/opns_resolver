# OPNS Resolver

OPNS are PoW domains built as 1satordinal on the Bitcoin SV Blockchain, this module provides function and express middleware to resolve OPNS domains

![Dynamic JSON Badge](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fsamooth%2Fopns_resolver%2Frefs%2Fheads%2Fmain%2Fpackage.json&query=version&label=semver)

## Setup

The signed endpoints need a private key. Create a `.env` file in your project root:

```
resolv_private=YOUR_KEY_IN_HEX
```

You can generate one with `PrivKey.fromRandom().toString('hex')` from `bsv2`. Importing this module never exits your process; a missing or invalid key is reported when a signing endpoint is called.

## opns_resolve( domain )

Basic function to call api and resolve an OPNS Domain. Returns a promise.

```javascript
import { opns_resolve } from  "opns_resolver"

let domain = "bsvdirect"
let response = await opns_resolve( domain )
let { outpoint, origin, owner } = response
```

## opns_serverPubKey( req, res, next )

Express controller that responds with the server public key: `{ pubKey }`.

## opns_resolver( req, res, next )

Express controller that resolves the domain in `req.domain`, then responds with the domain data signed by the server key:

```javascript
{
  opnsData,   // api response from opns_resolve
  pubKey,     // hex public key of the signer
  signature,  // hex ECDSA signature
  endian      // 'little'
}
```

If `req.domain` is missing it responds with `404`. If resolution or signing fails it calls `next(error)` when a `next` callback is provided, otherwise it responds with `500`.

```javascript
import express from 'express'
import { opns_resolver, opns_serverPubKey } from 'opns_resolver'

const app = express()
app.get('/pubkey', opns_serverPubKey)
app.get('/resolve/:domain', (req, res, next) => {
  req.domain = req.params.domain
  return opns_resolver(req, res, next)
})
```

## 1Sat Stack API ([docs](https://api.1sat.app/1sat/docs#tag/opns))

All exports below use `https://api.1sat.app/1sat` by default. Override the base URL with `onesat_api` in `.env`. Network or API errors throw an `Error` with an extra `status` property.

### Resolution

```javascript
import { onesat_resolve } from 'opns_resolver'

const { outpoint, origin, domain, owner } = await onesat_resolve('bsvdirect')
```

`onesat_resolve( domain )` uses `GET /opns/origin/{name}` and follows the domain satoshi through every spend (`GET /txo/{outpoint}` → `GET /beef/{txid}/tx?format=hex`) so `owner` is the **current holder**. `miner` is the address the OP-NS mint locked the domain artifact to at genesis (the miner), read from the origin output. It applies ordinal sat ordering: within a transaction, inputs are consumed in order and their satoshis assigned to outputs in order, which identifies the output carrying the sat at each hop. Results include `currentOutpoint`/`currentOutpoint1sat`, `hops`, and `spend` (when transferred). `outpoint` and `origin` are `txid_vout` strings (same format as `opns_resolve`); `outpoint1sat` is the `txid.vout` form. Tracing is bounded by `maxHops` (default 100) and guards against cycles.

```javascript
const { miner, owner, hops } = await onesat_resolve('bsvdirect')
// miner: genesis lock address | owner: current holder | hops: number of transfers
```

`onesat_resolver( req, res, next )` is the signed Express controller equivalent of `opns_resolver` for 1Sat resolutions.

### Raw endpoints

| Export | HTTP call |
|---|---|
| `onesat_opns_origin(name)` | `GET /opns/origin/{name}` → `{ name, outpoint }` |
| `onesat_opns_mine(name)` | `GET /opns/mine/{name}` → `{ domain, outpoint }` (prefix matching) |
| `onesat_opns_origins(outpoints)` | `POST /opns/origins` → map of outpoint → boolean |
| `onesat_opns_lookup(query, service = 'opns')` | `POST /opns/overlay/lookup` with `{ service, query }` |
| `onesat_opns_submit(transaction, topics)` | `POST /opns/overlay/submit` (`x-topics` header, raw tx bytes) |
| `onesat_opns_foreignGASPNode(topic, body)` | `POST /opns/overlay/requestForeignGASPNode` |
| `onesat_opns_syncResponse(topic, body)` | `POST /opns/overlay/requestSyncResponse` |
| `onesat_opns_listLookupServiceProviders()` | `GET /opns/overlay/listLookupServiceProviders` |
| `onesat_opns_listTopicManagers()` | `GET /opns/overlay/listTopicManagers` |
| `onesat_opns_crawl(token)` | `POST /admin/api/opns/crawl` (bearer auth; defaults to `onesat_admin_token` from `.env`) |
| `onesat_txo(outpoint)` | `GET /txo/{outpoint}` |
| `onesat_txo_spend(outpoint)` | `GET /txo/{outpoint}/spend` |
| `onesat_tx_hex(txid)` | `GET /beef/{txid}/tx?format=hex` |
| `onesat_owner(outpoint, options)` | Current holder address (`{ trace: false }` gives the miner address) |
| `onesat_miner(outpoint)` | Genesis lock address of the origin output (`onesat_origin_owner` is an alias) |
| `onesat_current_owner(outpoint, { offset, maxHops })` | `{ owner, outpoint, hops, spend }` after tracing spends |

Arguments are validated before any request is made: domain/topic/query/outpoints must be non-empty, and outpoints must be `txid_vout` or `txid.vout`.

If a spend chain cannot be traced (missing transaction, sat not found in outputs, cycle, or `maxHops` exceeded), an error is thrown with the reason.

#### Links

[OP-NS documentation](https://op0-2.gitbook.io/op-standard/protocols/op_ns)

[Github repo from original Smart Contract](https://github.com/op-enheimer/op-ns)

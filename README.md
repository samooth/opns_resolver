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

#### Links

[OP-NS documentation](https://op0-2.gitbook.io/op-standard/protocols/op_ns)

[Github repo from original Smart Contract](https://github.com/op-enheimer/op-ns)

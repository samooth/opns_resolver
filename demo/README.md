# OPNS Resolver Demo

A small Express app plus a CLI client showing the two ways this package resolves OPNS domains: the original `ordexplorer` lookup and the 1Sat Stack OPNS API with **miner vs current owner** resolution and ECDSA-signed responses.

## Setup

From the repository root:

```bash
npm install
cp .env.example .env
```

Set a hex private key in `.env` (used to sign responses):

```
resolv_private=YOUR_KEY_IN_HEX
```

Generate one with:

```bash
node -e "import('bsv2').then(({PrivKey}) => console.log(PrivKey.fromRandom().toString('hex')))"
```

Optional `.env` entries:

```
onesat_api=https://api.1sat.app/1sat   # override the 1Sat Stack base URL
onesat_admin_token=                     # only needed for the admin crawl endpoint
DEMO_PORT=3000                          # demo server port
```

`demo/server.js` loads the root `.env` explicitly, so it works from any cwd. If no key is set, the server still starts — only the signed endpoints return errors.

## Run

```bash
npm run demo
```

Open <http://localhost:3000>. Try `bsvdirect` (untransferred: miner == owner, hops 0) or any other mined name.

Then, in a second terminal, run the CLI client:

```bash
npm run demo:client
npm run demo:client -- someotherdomain
DEMO_URL=http://localhost:4000 npm run demo:client
```

The client prints each step and verifies the signatures locally with `bsv2`'s `Ecdsa.verify` against the SHA-256 of the exact JSON that was sent.

## Endpoints

| Endpoint | What it shows |
|---|---|
| `GET /` | Browser UI |
| `GET /api/health` | Version and whether signing is configured |
| `GET /api/pubkey` | `opns_serverPubKey` — server public key |
| `GET /api/resolve/:domain` | `opns_resolver` — signed ordexplorer resolution |
| `GET /api/resolve/:domain/raw` | `opns_resolve` — raw ordexplorer resolution |
| `GET /api/onesat/resolve/:domain` | `onesat_resolver` — signed 1Sat resolution |
| `GET /api/onesat/raw/:domain` | `onesat_resolve` — `miner`, `owner`, `hops`, outpoints |
| `GET /api/onesat/origin/:domain` | `GET /opns/origin/{name}` |
| `GET /api/onesat/mine/:domain` | `GET /opns/mine/{name}` (prefix matching) |
| `POST /api/onesat/origins` | `POST /opns/origins` with `{ "outpoints": ["txid.vout"] }` |
| `GET /api/onesat/owner/:outpoint?trace=false` | Miner address (origin lock) only |
| `GET /api/onesat/owner/:outpoint?miner=true` | Miner address |
| `GET /api/onesat/owner/:outpoint` | `{ owner, outpoint, hops, spend }` after tracing spends |
| `GET /api/onesat/txo/:outpoint` | `GET /txo/{outpoint}` |
| `GET /api/onesat/tx/:txid/hex` | Raw transaction hex from the BEEF endpoint |

Outpoints accept `txid.vout` and `txid_vout`.

## Example

```bash
curl -s localhost:3000/api/onesat/raw/bsvdirect | jq
# {
#   "domain": "bsvdirect",
#   "miner": "19YGez4yoDDz67GMdEHhFEFmXFK9BdNVUP",
#   "owner": "19YGez4yoDDz67GMdEHhFEFmXFK9BdNVUP",
#   "hops": 0,
#   "currentOutpoint": "2516af...aabb_2",
#   ...
# }
```

For a transferred domain, `miner` stays the genesis address while `owner` and `currentOutpoint` move to the current holder; `hops` counts the spend steps followed. Spend tracing uses ordinal sat ordering across every input of each spending transaction, bounded by `maxHops` (100) with cycle detection.

Signed endpoints return:

```json
{
  "opnsData": { "...": "resolution" },
  "pubKey": "02...",
  "signature": "30...",
  "endian": "little"
}
```

## Notes

- Both upstream APIs are live: `ordexplorer` and `https://api.1sat.app/1sat`. Failures surface as JSON `{ "error": "..." }` with the upstream HTTP status when available.
- The `demo/` folder is excluded from the npm package (`.npmignore`); Express is a dev dependency used only here.
- Never commit a real `.env` — it is gitignored.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { config } from 'dotenv'
import express from 'express'

// Load the repo .env explicitly so the demo works from any cwd.
config({ path: fileURLToPath(new URL('../.env', import.meta.url)) })

const packageJson = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'))

const {
	opns_resolve,
	opns_resolver,
	opns_serverPubKey,
	onesat_resolve,
	onesat_resolver,
	onesat_opns_origin,
	onesat_opns_mine,
	onesat_opns_origins,
	onesat_owner,
	onesat_miner,
	onesat_current_owner,
	onesat_txo,
	onesat_tx_hex
} = await import('../index.js')

if (!process.env.resolv_private) {
	console.warn('[demo] resolv_private is not set — signed endpoints will fail. See demo/README.md')
}

const app = express()
app.disable('x-powered-by')
app.use(express.json())

const PORT = Number(process.env.DEMO_PORT || 3000)
const withDomain = (handler) => (req, res, next) => {
	req.domain = req.params.domain
	return handler(req, res, next)
}

app.get('/', (req, res) => res.sendFile(fileURLToPath(new URL('./public/index.html', import.meta.url))))

app.get('/api/health', (req, res) => res.json({
	ok: true,
	version: packageJson.version,
	signedEndpointsReady: !!process.env.resolv_private
}))

// --- Original ordexplorer-based flow ---

app.get('/api/pubkey', opns_serverPubKey)

app.get('/api/resolve/:domain', withDomain(opns_resolver))

app.get('/api/resolve/:domain/raw', async (req, res) => res.json(await opns_resolve(req.params.domain)))

// --- 1Sat Stack flow: miner vs current owner ---

app.get('/api/onesat/resolve/:domain', withDomain(onesat_resolver))

app.get('/api/onesat/raw/:domain', async (req, res) => res.json(await onesat_resolve(req.params.domain)))

app.get('/api/onesat/origin/:domain', async (req, res) => res.json(await onesat_opns_origin(req.params.domain)))

app.get('/api/onesat/mine/:domain', async (req, res) => res.json(await onesat_opns_mine(req.params.domain)))

app.post('/api/onesat/origins', async (req, res) => res.json(await onesat_opns_origins(req.body?.outpoints)))

app.get('/api/onesat/owner/:outpoint', async (req, res) => {
	const { outpoint } = req.params
	if (req.query.miner === 'true') return res.json({ miner: await onesat_miner(outpoint) })
	if (req.query.trace === 'false') return res.json({ miner: await onesat_owner(outpoint, { trace: false }) })
	return res.json(await onesat_current_owner(outpoint))
})

app.get('/api/onesat/txo/:outpoint', async (req, res) => res.json(await onesat_txo(req.params.outpoint)))

app.get('/api/onesat/tx/:txid/hex', async (req, res) => res.type('text/plain').send(await onesat_tx_hex(req.params.txid)))

// --- Errors ---

app.use((error, req, res, next) => {
	console.error(`[demo] ${req.method} ${req.path}: ${error.message}`)
	if (res.headersSent) return next(error)
	const validationError = /invalid |needed as arg|domain string|non-empty/.test(error.message)
	return res.status(error.status || (validationError ? 400 : 500)).json({ error: error.message })
})

app.listen(PORT, () => console.log(`OPNS demo running at http://localhost:${PORT}`))

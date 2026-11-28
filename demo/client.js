import { Ecdsa, Hash, PubKey, Sig } from 'bsv2'

const BASE = (process.env.DEMO_URL || 'http://localhost:3000').replace(/\/$/, '')
const domain = process.argv[2] || process.env.DEMO_DOMAIN || 'bsvdirect'
const encoded = encodeURIComponent(domain)

const request = async (path, options) => {
	const response = await fetch(`${BASE}${path}`, options)
	const text = await response.text()
	let data
	try { data = JSON.parse(text) } catch { data = text }
	if (!response.ok) throw new Error((data && (data.error || data.message)) || `HTTP ${response.status}`)
	return data
}

const get = (path) => request(path)
const post = (path, body) => request(path, {
	method: 'POST',
	headers: { 'Content-Type': 'application/json' },
	body: JSON.stringify(body)
})

const verifies = (signed, data = signed.opnsData) => {
	try {
		const hash = Hash.sha256(Buffer.from(JSON.stringify(data), 'utf8'))
		return Ecdsa.verify(hash, Sig.fromDer(Buffer.from(signed.signature, 'hex')), PubKey.fromString(signed.pubKey), 'little')
	} catch { return false }
}

const step = async (label, fn) => {
	try {
		const result = await fn()
		console.log(`\n== ${label} ==`)
		console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2))
		return result
	} catch (error) {
		console.log(`\n== ${label} ==\n  skipped: ${error.message}`)
		return null
	}
}

console.log(`OPNS demo client → ${BASE} | domain: ${domain}`)

try {
	const health = await get('/api/health')
	console.log(`server v${health.version} | signed endpoints ready: ${health.signedEndpointsReady}`)
} catch (error) {
	console.error(`Cannot reach ${BASE}: ${error.message}`)
	console.error('Start the server first with: npm run demo')
	process.exit(1)
}

const plain = await step('1Sat resolution (miner vs current owner)', () => get(`/api/onesat/raw/${encoded}`))
await step('Origin outpoint', () => get(`/api/onesat/origin/${encoded}`))
if (plain?.outpoint1sat) {
	await step('Miner (origin lock address)', () => get(`/api/onesat/owner/${encodeURIComponent(plain.outpoint1sat)}?miner=true`))
	await step('Current holder (spend trace)', () => get(`/api/onesat/owner/${encodeURIComponent(plain.outpoint1sat)}`))
	await step('TXO record', () => get(`/api/onesat/txo/${encodeURIComponent(plain.outpoint1sat)}`))
	await step('Bulk origin validation', () => post('/api/onesat/origins', { outpoints: [plain.outpoint1sat] }))
}

const pubKey = await step('Server public key', () => get('/api/pubkey'))

for (const [label, path] of [
	['Signed 1Sat resolution', `/api/onesat/resolve/${encoded}`],
	['Signed ordexplorer resolution', `/api/resolve/${encoded}`]
]) {
	const signed = await step(label, () => get(path))
	if (signed?.signature) {
		console.log(`  signature: ${verifies(signed) ? 'VALID' : 'INVALID'}`)
		if (pubKey?.pubKey) console.log(`  signer matches server key: ${pubKey.pubKey === signed.pubKey}`)
	}
}

console.log('\nDone. Open the server in a browser for the interactive version.')

import 'dotenv/config'
import { Address, Tx } from 'bsv2'
import { signResolution } from './signing.js'

// 1Sat Stack API: https://api.1sat.app/1sat/docs
export const ONESAT_API_BASE = (process.env.onesat_api || 'https://api.1sat.app/1sat').replace(/\/$/, '')

const requireName = (name) => {
	if (!name || typeof name != 'string' || name.length == 0) throw new Error('domain string needed as arg')
	return name
}

// Both txid_vout and txid.vout are accepted by the 1Sat API; normalize as needed
const outpointParts = (outpoint) => {
	const match = /^([0-9a-f]{64})[._](\d+)$/i.exec(String(outpoint))
	if (!match) throw new Error(`invalid outpoint: ${outpoint}`)
	return [match[1], match[2]]
}
const apiOutpoint = (outpoint) => outpointParts(outpoint).join('.')
const requireTxid = (txid) => {
	if (typeof txid != 'string' || !/^[0-9a-f]{64}$/i.test(txid)) throw new Error(`invalid txid: ${txid}`)
	return txid
}

const toBytes = (transaction) => {
	if (typeof transaction == 'string') return Buffer.from(transaction, 'hex')
	if (transaction == null || typeof transaction.length != 'number') throw new Error('transaction bytes needed as arg')
	return Buffer.from(transaction)
}

const request = async (path, { method = 'GET', query, body, headers = {}, bytes } = {}) => {
	const url = new URL(`${ONESAT_API_BASE}${path}`)
	for (const [key, value] of Object.entries(query || {})) {
		if (value !== undefined && value !== null) url.searchParams.set(key, String(value))
	}

	const options = { method, headers: { ...headers } }
	if (bytes !== undefined) {
		options.body = toBytes(bytes)
		options.headers['Content-Type'] = 'application/octet-stream'
	} else if (body !== undefined) {
		options.body = JSON.stringify(body)
		options.headers['Content-Type'] = 'application/json'
	}

	const response = await fetch(url, options)
	const text = await response.text()
	let data = text
	try { data = text ? JSON.parse(text) : null } catch { /* plain text, e.g. tx hex */ }

	if (!response.ok) {
		const message = (data && (data.error || data.message)) || (typeof data == 'string' && data) || `HTTP ${response.status}`
		const error = new Error(message)
		error.status = response.status
		throw error
	}
	return data
}

// --- /opns ---

export const onesat_opns_origin = (name) => request(`/opns/origin/${encodeURIComponent(requireName(name))}`)

export const onesat_opns_mine = (name) => request(`/opns/mine/${encodeURIComponent(requireName(name))}`)

export const onesat_opns_origins = (outpoints) => {
	if (!Array.isArray(outpoints) || outpoints.length == 0) throw new Error('outpoints array needed as arg')
	return request('/opns/origins', { method: 'POST', body: outpoints.map(String) })
}

export const onesat_opns_listLookupServiceProviders = () => request('/opns/overlay/listLookupServiceProviders')

export const onesat_opns_listTopicManagers = () => request('/opns/overlay/listTopicManagers')

// Query shape is service-specific and not documented by the API; it is passed through unchanged.
export const onesat_opns_lookup = (query, service = 'opns') => {
	if (!query || typeof query != 'object' || Array.isArray(query) || Object.keys(query).length == 0) throw new Error('non-empty query object needed as arg')
	return request('/opns/overlay/lookup', { method: 'POST', body: { service, query } })
}

export const onesat_opns_submit = (transaction, topics) => {
	if (!topics || (Array.isArray(topics) && topics.length == 0)) throw new Error('topic name(s) needed as arg')
	const topicHeader = Array.isArray(topics) ? topics.join(',') : String(topics)
	return request('/opns/overlay/submit', { method: 'POST', bytes: transaction, headers: { 'x-topics': topicHeader } })
}

export const onesat_opns_foreignGASPNode = (topic, body) => {
	if (!topic || typeof topic != 'string') throw new Error('topic needed as arg')
	return request('/opns/overlay/requestForeignGASPNode', { method: 'POST', body, headers: { 'X-BSV-Topic': topic } })
}

export const onesat_opns_syncResponse = (topic, body) => {
	if (!topic || typeof topic != 'string') throw new Error('topic needed as arg')
	return request('/opns/overlay/requestSyncResponse', { method: 'POST', body, headers: { 'X-BSV-Topic': topic } })
}

// Admin endpoint: requires a bearer token (onesat_admin_token in .env)
export const onesat_opns_crawl = (token = process.env.onesat_admin_token) => {
	if (!token) throw new Error('admin bearer token needed for opns crawl')
	return request('/admin/api/opns/crawl', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
}

// --- TXO / owner ---

export const onesat_txo = (outpoint) => request(`/txo/${encodeURIComponent(apiOutpoint(outpoint))}`)

export const onesat_txo_spend = (outpoint) => request(`/txo/${encodeURIComponent(apiOutpoint(outpoint))}/spend`)

export const onesat_tx_hex = (txid) => request(`/beef/${requireTxid(txid)}/tx`, { query: { format: 'hex' } })

const inputOutpoint = (input) => `${Buffer.from(input.txHashBuf).reverse().toString('hex')}_${input.txOutNum}`

// The TXO index has no address field, so addresses come from output scripts in
// raw transactions served by the BEEF endpoint (cached for a single trace).
const newTxReader = () => {
	const cache = new Map()
	const getTx = async (txid) => {
		if (!cache.has(txid)) {
			const hex = await onesat_tx_hex(txid)
			cache.set(txid, Tx.fromHex(typeof hex == 'string' ? hex.trim() : ''))
		}
		return cache.get(txid)
	}
	const outputAt = async (outpoint) => {
		const [txid, vout] = outpointParts(outpoint)
		const output = (await getTx(txid)).txOuts[Number(vout)]
		if (!output) throw new Error(`output ${vout} not found in transaction ${txid}`)
		return output
	}
	const addressAt = async (outpoint) => {
		const output = await outputAt(outpoint)
		try { return Address.fromTxOutScript(output.script).toString() } catch (error) {
			throw new Error(`cannot derive owner from ${outpoint}: ${error.message}`)
		}
	}
	return { getTx, outputAt, addressAt }
}

// The OP-NS mint locks the domain artifact to an address chosen by the miner;
// that is the origin output's address, regardless of later transfers.
export const onesat_miner = async (outpoint) => newTxReader().addressAt(outpoint)
export const onesat_origin_owner = onesat_miner

// Follow the 1sat ordinal through spending transactions. Within a transaction,
// input satoshis are consumed in input order, then assigned to outputs in order;
// that mapping identifies which output carries the sat at each hop.
export const onesat_current_owner = async (outpoint, { offset = 0, maxHops = 100 } = {}) => {
	const normalized = outpointParts(outpoint).join('_')
	const { getTx, outputAt, addressAt } = newTxReader()
	const visited = new Set()

	let current = normalized
	let satOffset = offset
	let firstSpend = null
	let hops = 0

	while (true) {
		if (visited.has(current)) throw new Error(`spend cycle detected at ${current}`)
		visited.add(current)

		const spend = (await onesat_txo(current))?.spend || null
		if (!spend) break
		if (!firstSpend) firstSpend = spend
		if (hops >= maxHops) throw new Error(`spend chain exceeded maxHops (${maxHops})`)

		const tx = await getTx(spend)
		const inputIndex = tx.txIns.findIndex((input) => inputOutpoint(input) == current)
		if (inputIndex < 0) throw new Error(`spending transaction ${spend} does not spend ${current}`)

		let position = satOffset
		for (let i = 0; i < inputIndex; i++) {
			position += (await outputAt(inputOutpoint(tx.txIns[i]))).valueBn.toNumber()
		}

		let cumulative = 0
		let nextVout = -1
		let nextOffset = 0
		for (const [index, output] of tx.txOuts.entries()) {
			const count = output.valueBn.toNumber()
			if (position >= cumulative && position < cumulative + count) {
				nextVout = index
				nextOffset = position - cumulative
				break
			}
			cumulative += count
		}
		if (nextVout < 0) throw new Error(`sat not found in outputs of ${spend} (position ${position})`)

		current = `${spend}_${nextVout}`
		satOffset = nextOffset
		hops++
	}

	return { owner: await addressAt(current), outpoint: current, hops, spend: firstSpend }
}

// Current holder by default; pass { trace: false } for the original output's address.
export const onesat_owner = async (outpoint, options) => {
	if (options?.trace === false) return onesat_miner(outpoint)
	return (await onesat_current_owner(outpoint, options)).owner
}

// Backward-compatible shape with opns_resolve(): outpoint/origin use txid_vout
export const onesat_resolve = async (domain) => {
	requireName(domain)
	const origin = await onesat_opns_origin(domain)
	const [txid, vout] = outpointParts(origin.outpoint)
	const outpoint = `${txid}_${vout}`
	const miner = await onesat_miner(outpoint)
	const { owner, outpoint: current, hops, spend } = await onesat_current_owner(outpoint)
	const [currentTxid, currentVout] = outpointParts(current)

	return {
		outpoint,
		origin: outpoint,
		domain: origin.name || domain,
		miner,
		owner,
		map: null,
		outpoint1sat: `${txid}.${vout}`,
		currentOutpoint: current,
		currentOutpoint1sat: `${currentTxid}.${currentVout}`,
		hops,
		...(spend ? { spend } : {})
	}
}

export const onesat_resolver = async (req, res, next) => {
	const domain = req?.domain
	if (!domain) return res.status(404).json({ error: "Ask for an OPNS domain, and i'll tell you where it came and where it is" })

	try {
		const data = await onesat_resolve(domain)
		return res.send({ opnsData: data, ...signResolution(data) })
	} catch (error) {
		if (next) return next(error)
		return res.status(500).json({ error: error.message })
	}
}

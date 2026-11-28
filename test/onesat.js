import test from 'tape'
import { Address, Bn, Ecdsa, Hash, PrivKey, PubKey, Script, Sig, Tx, TxIn, TxOut } from 'bsv2'

import {
	ONESAT_API_BASE,
	onesat_opns_origin,
	onesat_opns_mine,
	onesat_opns_origins,
	onesat_opns_lookup,
	onesat_opns_submit,
	onesat_opns_foreignGASPNode,
	onesat_opns_syncResponse,
	onesat_opns_listLookupServiceProviders,
	onesat_opns_listTopicManagers,
	onesat_opns_crawl,
	onesat_txo,
	onesat_txo_spend,
	onesat_tx_hex,
	onesat_owner,
	onesat_miner,
	onesat_origin_owner,
	onesat_current_owner,
	onesat_resolve,
	onesat_resolver
} from '../onesat.js'
import { onesat_resolve as reexported_resolve } from '../index.js'

const TXID = '2516af0bccc0272fa3492a830299f52d698e6ca1b951720de3cced3c5a3caabb'
const OUTPOINT = `${TXID}.2`
const OWNER = '19YGez4yoDDz67GMdEHhFEFmXFK9BdNVUP'
const OTHER = '1AYMzkMmpv3yxmL5BKocgJcG3aVX1FrqHa'
const DOMAIN = 'bsvdirect'

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const plain = (body, status = 200) => new Response(body, { status })

const withFetch = (handler) => {
	const previous = globalThis.fetch
	globalThis.fetch = async (url, options) => handler(String(url), options || {})
	return () => { globalThis.fetch = previous }
}

const rejects = async (fn) => {
	try { await fn(); return null } catch (error) { return error }
}

const verifies = (data, pubKeyHex, signatureHex) => {
	const hash = Hash.sha256(Buffer.from(JSON.stringify(data), 'utf8'))
	try {
		return Ecdsa.verify(hash, Sig.fromDer(Buffer.from(signatureHex, 'hex')), PubKey.fromString(pubKeyHex), 'little')
	} catch { return false }
}

const HOLDER = Address.fromRandom().toString()
const mkTx = (inputs, outputs) => {
	const tx = new Tx()
	for (const [txid, vout] of inputs) {
		tx.addTxIn(TxIn.fromProperties(Buffer.from(txid, 'hex').reverse(), vout, Script.fromBuffer(Buffer.alloc(0)), 0xffffffff))
	}
	for (const [sats, address] of outputs) {
		tx.addTxOut(TxOut.fromProperties(new Bn(sats), Address.fromString(address).toTxOutScript()))
	}
	return tx.toString()
}

const mockResolutionFetch = (t) => {
	const tx = new Tx()
	tx.addTxOut(TxOut.fromProperties(new Bn(1), Address.fromString(OTHER).toTxOutScript()))
	tx.addTxOut(TxOut.fromProperties(new Bn(1), Address.fromString(OTHER).toTxOutScript()))
	tx.addTxOut(TxOut.fromProperties(new Bn(1), Address.fromString(OWNER).toTxOutScript()))

	return withFetch((url) => {
		if (url == `${ONESAT_API_BASE}/opns/origin/${DOMAIN}`) return json({ name: DOMAIN, outpoint: OUTPOINT })
		if (url == `${ONESAT_API_BASE}/txo/${OUTPOINT}`) return json({ outpoint: OUTPOINT, score: 0 })
		if (url == `${ONESAT_API_BASE}/beef/${TXID}/tx?format=hex`) return plain(tx.toString())
		t.fail(`unexpected fetch: ${url}`)
	})
}

test('onesat_opns_origin and onesat_opns_mine', async (t) => {
	const restore = withFetch((url) => {
		if (url == `${ONESAT_API_BASE}/opns/origin/${DOMAIN}`) return json({ name: DOMAIN, outpoint: OUTPOINT })
		if (url == `${ONESAT_API_BASE}/opns/mine/${DOMAIN}`) return json({ domain: DOMAIN, outpoint: OUTPOINT })
		t.fail(`unexpected fetch: ${url}`)
	})
	try {
		t.deepEqual(await onesat_opns_origin(DOMAIN), { name: DOMAIN, outpoint: OUTPOINT })
		t.deepEqual(await onesat_opns_mine(DOMAIN), { domain: DOMAIN, outpoint: OUTPOINT })
		t.ok(await rejects(() => onesat_opns_origin('')), 'empty domain is rejected')
	} finally { restore() }
})

test('onesat_opns_origins', async (t) => {
	const restore = withFetch((url, options) => {
		t.equal(url, `${ONESAT_API_BASE}/opns/origins`)
		t.equal(options.method, 'POST')
		t.equal(options.headers['Content-Type'], 'application/json')
		t.deepEqual(JSON.parse(options.body), [OUTPOINT])
		return json({ [OUTPOINT]: true })
	})
	try {
		t.deepEqual(await onesat_opns_origins([OUTPOINT]), { [OUTPOINT]: true })
		t.ok(await rejects(() => onesat_opns_origins([])), 'empty array is rejected')
	} finally { restore() }
})

test('onesat_opns_lookup', async (t) => {
	const restore = withFetch((url, options) => {
		t.equal(url, `${ONESAT_API_BASE}/opns/overlay/lookup`)
		t.equal(options.method, 'POST')
		t.deepEqual(JSON.parse(options.body), { service: 'opns', query: { domain: DOMAIN } })
		return json({ outputs: null, result: '', type: 'output-list' })
	})
	try {
		const result = await onesat_opns_lookup({ domain: DOMAIN })
		t.equal(result.type, 'output-list')
		t.ok(await rejects(() => onesat_opns_lookup({})), 'empty query is rejected')
	} finally { restore() }
})

test('onesat_opns_submit sends raw bytes and x-topics', async (t) => {
	const bytes = Buffer.from('deadbeef', 'hex')
	const restore = withFetch((url, options) => {
		t.equal(url, `${ONESAT_API_BASE}/opns/overlay/submit`)
		t.equal(options.method, 'POST')
		t.equal(options.headers['x-topics'], 'tm_opns,opns')
		t.equal(options.headers['Content-Type'], 'application/octet-stream')
		t.equal(options.body.toString('hex'), 'deadbeef')
		return json({ status: 'ok' })
	})
	try {
		t.deepEqual(await onesat_opns_submit(bytes, ['tm_opns', 'opns']), { status: 'ok' })
		t.ok(await rejects(() => onesat_opns_submit(bytes, [])), 'empty topics are rejected')
	} finally { restore() }
})

test('overlay discovery, GASP helpers and admin crawl', async (t) => {
	const seen = []
	const restore = withFetch((url, options) => {
		seen.push([url, options])
		if (url.endsWith('/overlay/listLookupServiceProviders')) return json({ opns: { name: 'OpNS' } })
		if (url.endsWith('/overlay/listTopicManagers')) return json({ tm_opns: { name: 'OpNS' } })
		if (url.endsWith('/overlay/requestForeignGASPNode')) return json({ ok: true })
		if (url.endsWith('/overlay/requestSyncResponse')) return json({ ok: true })
		if (url.endsWith('/admin/api/opns/crawl')) return json({ message: 'crawling' })
		t.fail(`unexpected fetch: ${url}`)
	})
	try {
		t.deepEqual(await onesat_opns_listLookupServiceProviders(), { opns: { name: 'OpNS' } })
		t.deepEqual(await onesat_opns_listTopicManagers(), { tm_opns: { name: 'OpNS' } })
		t.deepEqual(await onesat_opns_foreignGASPNode('tm_opns', { graphID: 'g' }), { ok: true })
		t.equal(seen[2][1].headers['X-BSV-Topic'], 'tm_opns')
		t.deepEqual(await onesat_opns_syncResponse('tm_opns', { from: 0 }), { ok: true })
		t.equal(seen[3][1].headers['X-BSV-Topic'], 'tm_opns')
		t.deepEqual(await onesat_opns_crawl('secret'), { message: 'crawling' })
		t.equal(seen[4][1].headers.Authorization, 'Bearer secret')
		t.ok(await rejects(() => onesat_opns_crawl(null)), 'missing token is rejected')
	} finally { restore() }
})

test('onesat_txo, onesat_tx_hex and onesat_owner', async (t) => {
	const tx = new Tx()
	tx.addTxOut(TxOut.fromProperties(new Bn(1), Address.fromString(OTHER).toTxOutScript()))
	tx.addTxOut(TxOut.fromProperties(new Bn(1), Address.fromString(OTHER).toTxOutScript()))
	tx.addTxOut(TxOut.fromProperties(new Bn(1), Address.fromString(OWNER).toTxOutScript()))
	const restore = withFetch((url) => {
		if (url == `${ONESAT_API_BASE}/txo/${OUTPOINT}`) return json({ outpoint: OUTPOINT, score: 0 })
		if (url == `${ONESAT_API_BASE}/beef/${TXID}/tx?format=hex`) return plain(tx.toString())
		t.fail(`unexpected fetch: ${url}`)
	})
	try {
		t.deepEqual(await onesat_txo(OUTPOINT.replace('.', '_')), { outpoint: OUTPOINT, score: 0 })
		t.equal(await onesat_tx_hex(TXID), tx.toString())
		t.equal(await onesat_owner(OUTPOINT), OWNER)
		t.ok(await rejects(() => onesat_owner('not-an-outpoint')), 'invalid outpoint is rejected')
	} finally { restore() }
})

test('onesat_resolve returns an ordexplorer-compatible shape', async (t) => {
	const restore = mockResolutionFetch(t)
	try {
		const result = await onesat_resolve(DOMAIN)
		t.equal(result.domain, DOMAIN)
		t.equal(result.outpoint, `${TXID}_2`)
		t.equal(result.origin, `${TXID}_2`)
		t.equal(result.outpoint1sat, OUTPOINT)
		t.equal(result.owner, OWNER)
		t.equal(result.miner, OWNER)
		t.equal(result.currentOutpoint, `${TXID}_2`)
		t.equal(result.currentOutpoint1sat, OUTPOINT)
		t.equal(result.hops, 0)
		t.equal(result.map, null)
		t.equal(reexported_resolve, onesat_resolve, 'exported from package index')
	} finally { restore() }
})

test('API errors are surfaced with status', async (t) => {
	const restore = withFetch(() => json({ error: 'No outpoint found' }, 404))
	try {
		const error = await rejects(() => onesat_opns_origin('missing'))
		t.equal(error.message, 'No outpoint found')
		t.equal(error.status, 404)
	} finally { restore() }
})

test('onesat_resolver middleware', async (t) => {
	const savedKey = process.env.resolv_private
	process.env.resolv_private = PrivKey.fromRandom().toString('hex')
	const restore = mockResolutionFetch(t)

	const makeRes = () => {
		const res = {}
		res.status = (code) => { res.statusCode = code; return res }
		res.json = (body) => { res.body = body; res.sent = true; return res }
		res.send = (body) => { res.body = body; res.sent = true; return res }
		return res
	}

	try {
		const missing = makeRes()
		await onesat_resolver({}, missing)
		t.equal(missing.statusCode, 404)

		const ok = makeRes()
		await onesat_resolver({ domain: DOMAIN }, ok)
		t.ok(Array.isArray(Object.keys(ok.body)))
		t.equal(ok.body.opnsData.owner, OWNER)
		t.ok(ok.body.pubKey, 'pubKey present')
		t.ok(ok.body.signature, 'signature present')
		t.equal(ok.body.endian, 'little')
		t.ok(verifies(ok.body.opnsData, ok.body.pubKey, ok.body.signature), 'signature verifies over the 1Sat resolution')
	} finally {
		restore()
		if (savedKey === undefined) delete process.env.resolv_private
		else process.env.resolv_private = savedKey
	}
})

test('onesat_current_owner follows spends to the current holder', async (t) => {
	const A = 'a'.repeat(64)
	const B = 'b'.repeat(64)
	const S1 = 'c'.repeat(64)
	const S2 = 'd'.repeat(64)
	const txs = {
		[A]: mkTx([[B, 1]], [[1, OWNER]]),
		[B]: mkTx([[A, 1]], [[3, OTHER]]),
		[S1]: mkTx([[A, 0], [B, 0]], [[1, OTHER], [1, OWNER], [2, OTHER]]),
		[S2]: mkTx([[S1, 0]], [[1, HOLDER]])
	}
	const spends = { [`${A}.0`]: S1, [`${S1}.0`]: S2 }
	const restore = withFetch((url) => {
		if (url == `${ONESAT_API_BASE}/opns/origin/${DOMAIN}`) return json({ name: DOMAIN, outpoint: `${A}.0` })
		const txo = url.match(/\/txo\/([0-9a-f]{64}\.\d+)(?:\/spend)?$/)
		if (txo) return json({ outpoint: txo[1], spend: spends[txo[1]] || null })
		const beef = url.match(/\/beef\/([0-9a-f]{64})\/tx\?format=hex$/)
		if (beef) return plain(txs[beef[1]])
		t.fail(`unexpected fetch: ${url}`)
	})

	try {
		const traced = await onesat_current_owner(`${A}_0`)
		t.equal(traced.owner, HOLDER, 'final output address is the current holder')
		t.equal(traced.outpoint, `${S2}_0`)
		t.equal(traced.hops, 2)
		t.equal(traced.spend, S1)
		t.equal(await onesat_owner(`${A}_0`), HOLDER, 'onesat_owner traces by default')
		t.equal(await onesat_miner(`${A}_0`), OWNER, 'miner is the origin lock address')
		t.equal(await onesat_origin_owner(`${A}_0`), OWNER, 'legacy alias stays available')
		t.equal(await onesat_owner(`${A}_0`, { trace: false }), OWNER, 'trace:false keeps old behavior')

		const resolved = await onesat_resolve(DOMAIN)
		t.equal(resolved.owner, HOLDER)
		t.equal(resolved.miner, OWNER)
		t.equal(resolved.currentOutpoint, `${S2}_0`)
		t.equal(resolved.hops, 2)
		t.equal(resolved.spend, S1)

		const error = await rejects(() => onesat_current_owner(`${A}_0`, { maxHops: 0 }))
		t.ok(/maxHops/.test(error.message), 'maxHops guard works')

		const spend = await onesat_txo_spend(`${A}_0`)
		t.deepEqual(spend, { outpoint: `${A}.0`, spend: S1 })
	} finally { restore() }
})

test('sat offset maps to the correct output of a spending transaction', async (t) => {
	const C = 'e'.repeat(64)
	const S = 'f'.repeat(64)
	const txs = {
		[C]: mkTx([], [[3, OTHER]]),
		[S]: mkTx([[C, 0]], [[1, OTHER], [1, OTHER], [1, HOLDER]])
	}
	const restore = withFetch((url) => {
		const txo = url.match(/\/txo\/([0-9a-f]{64}\.\d+)$/)
		if (txo) return json({ outpoint: txo[1], spend: txo[1] == `${C}.0` ? S : null })
		const beef = url.match(/\/beef\/([0-9a-f]{64})\/tx\?format=hex$/)
		if (beef) return plain(txs[beef[1]])
		t.fail(`unexpected fetch: ${url}`)
	})
	try {
		const traced = await onesat_current_owner(`${C}_0`, { offset: 2 })
		t.equal(traced.outpoint, `${S}_2`)
		t.equal(traced.owner, HOLDER)
	} finally { restore() }
})

test('argument validation happens before any network request', async (t) => {
	const restore = withFetch(() => {
		t.fail('unexpected fetch')
		return json({})
	})
	try {
		const cases = [
			['opns_mine', () => onesat_opns_mine('')],
			['opns_origins', () => onesat_opns_origins('not-an-array')],
			['opns_lookup', () => onesat_opns_lookup(null)],
			['opns_submit', () => onesat_opns_submit(Buffer.from('00', 'hex'), '')],
			['foreignGASPNode', () => onesat_opns_foreignGASPNode('', {})],
			['syncResponse', () => onesat_opns_syncResponse('', {})],
			['tx_hex', () => onesat_tx_hex('')],
			['txo', () => onesat_txo('bad')],
			['miner', () => onesat_miner('bad')],
			['owner', () => onesat_owner('bad')],
			['current_owner', () => onesat_current_owner('bad')],
			['resolve', () => onesat_resolve('')]
		]
		for (const [name, fn] of cases) t.ok(await rejects(fn), `${name} rejects invalid input`)

		const savedToken = process.env.onesat_admin_token
		delete process.env.onesat_admin_token
		t.ok(await rejects(() => onesat_opns_crawl()), 'crawl rejects missing token')
		if (savedToken !== undefined) process.env.onesat_admin_token = savedToken
	} finally { restore() }
})

test('message errors, plain-text errors and network failures', async (t) => {
	const restore = withFetch((url) => {
		if (url.includes('message-error')) return json({ message: 'bad request' }, 400)
		if (url.includes('text-error')) return plain('upstream failure', 503)
		t.fail(`unexpected fetch: ${url}`)
	})
	try {
		const messageError = await rejects(() => onesat_opns_origin('message-error'))
		t.equal(messageError.message, 'bad request')
		t.equal(messageError.status, 400)

		const textError = await rejects(() => onesat_opns_origin('text-error'))
		t.equal(textError.message, 'upstream failure')
		t.equal(textError.status, 503)
	} finally { restore() }

	const failingFetch = withFetch(() => { throw new Error('socket closed') })
	try {
		const networkError = await rejects(() => onesat_opns_origin('any'))
		t.equal(networkError.message, 'socket closed')
	} finally { failingFetch() }
})

test('onesat_api environment override', async (t) => {
	const saved = process.env.onesat_api
	process.env.onesat_api = 'https://example.test/1sat/'
	try {
		const mod = await import('../onesat.js?base-override=1')
		t.equal(mod.ONESAT_API_BASE, 'https://example.test/1sat', 'trailing slash stripped')
		const restore = withFetch((url) => {
			t.equal(url, 'https://example.test/1sat/opns/origin/x')
			return json({ name: 'x', outpoint: `${'a'.repeat(64)}.0` })
		})
		try { await mod.onesat_opns_origin('x') } finally { restore() }
	} finally {
		if (saved === undefined) delete process.env.onesat_api
		else process.env.onesat_api = saved
	}
})

test('tracing accounts for satoshis in earlier inputs', async (t) => {
	const A = '1'.repeat(64)
	const B = '2'.repeat(64)
	const S = '3'.repeat(64)
	const txs = {
		[B]: mkTx([], [[3, OTHER]]),
		[S]: mkTx([[B, 0], [A, 0]], [[3, OTHER], [1, HOLDER]])
	}
	const restore = withFetch((url) => {
		const txo = url.match(/\/txo\/([0-9a-f]{64}\.\d+)$/)
		if (txo) return json({ outpoint: txo[1], spend: txo[1] == `${A}.0` ? S : null })
		const beef = url.match(/\/beef\/([0-9a-f]{64})\/tx\?format=hex$/)
		if (beef) return plain(txs[beef[1]])
		t.fail(`unexpected fetch: ${url}`)
	})
	try {
		const traced = await onesat_current_owner(`${A}_0`)
		t.equal(traced.outpoint, `${S}_1`, 'sat lands in output 1 after 3 preceding satoshis')
		t.equal(traced.owner, HOLDER)
	} finally { restore() }
})

test('tracing rejects malformed spend chains and unindexed outputs are unspent', async (t) => {
	const A = '4'.repeat(64)
	const B = '5'.repeat(64)
	const S = '6'.repeat(64)
	const M = '9'.repeat(64)
	const txs = {
		[A]: mkTx([], [[1, OWNER]]),
		[S]: mkTx([[B, 0]], [[1, HOLDER]]),
		[M]: mkTx([[A, 0]], [[1, OTHER], [1, OTHER]])
	}

	const notSpent = withFetch((url) => {
		const txo = url.match(/\/txo\/([0-9a-f]{64}\.\d+)$/)
		if (txo) return json(null)
		const beef = url.match(/\/beef\/([0-9a-f]{64})\/tx\?format=hex$/)
		if (beef) return plain(txs[beef[1]])
		t.fail(`unexpected fetch: ${url}`)
	})
	try {
		t.equal(await onesat_owner(`${A}_0`), OWNER, 'null TXO means unspent')
		const outOfRange = await rejects(() => onesat_miner(`${A}_9`))
		t.ok(/output 9 not found/.test(outOfRange.message))
	} finally { notSpent() }

	const badSpend = withFetch((url) => {
		if (url.includes('/txo/')) return json({ spend: S })
		const beef = url.match(/\/beef\/([0-9a-f]{64})\/tx\?format=hex$/)
		if (beef) return plain(txs[S])
		t.fail(`unexpected fetch: ${url}`)
	})
	try {
		const wrongInput = await rejects(() => onesat_current_owner(`${A}_0`))
		t.ok(/does not spend/.test(wrongInput.message), 'spending tx must reference the outpoint')
	} finally { badSpend() }

	const missingSat = withFetch((url) => {
		if (url.includes('/txo/')) return json({ spend: M })
		return plain(txs[M])
	})
	try {
		const error = await rejects(() => onesat_current_owner(`${A}_0`, { offset: 4 }))
		t.ok(/sat not found/.test(error.message), 'position beyond outputs is rejected')
	} finally { missingSat() }
})

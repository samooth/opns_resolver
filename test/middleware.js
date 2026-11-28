import test from 'tape'
import ordexplorer from 'ordexplorer'
import { Ecdsa, Hash, KeyPair, PrivKey, PubKey, Sig } from 'bsv2'

import { opns_resolve, opns_resolver, opns_serverPubKey } from '../index.js'

const DATA = {
	outpoint: '2516af0bccc0272fa3492a830299f52d698e6ca1b951720de3cced3c5a3caabb_2',
	origin: '2516af0bccc0272fa3492a830299f52d698e6ca1b951720de3cced3c5a3caabb_2',
	domain: 'bsvdirect',
	owner: '19YGez4yoDDz67GMdEHhFEFmXFK9BdNVUP',
	map: null
}

const makeRes = () => {
	const res = {}
	res.status = (code) => { res.statusCode = code; return res }
	res.json = (body) => { res.body = body; res.sent = true; return res }
	res.send = (body) => { res.body = body; res.sent = true; return res }
	return res
}

const verifies = (data, pubKeyHex, signatureHex) => {
	const hash = Hash.sha256(Buffer.from(JSON.stringify(data), 'utf8'))
	try {
		return Ecdsa.verify(hash, Sig.fromDer(Buffer.from(signatureHex, 'hex')), PubKey.fromString(pubKeyHex), 'little')
	} catch { return false }
}

const withKey = async (fn) => {
	const saved = process.env.resolv_private
	const privKey = PrivKey.fromRandom()
	process.env.resolv_private = privKey.toString('hex')
	try { return await fn(KeyPair.fromPrivKey(privKey).pubKey.toString()) } finally {
		if (saved === undefined) delete process.env.resolv_private
		else process.env.resolv_private = saved
	}
}

const withExplorer = async (fn, get) => {
	const saved = ordexplorer.opns.get
	ordexplorer.opns.get = get
	try { return await fn() } finally { ordexplorer.opns.get = saved }
}

test('opns_resolve validates its argument', async (t) => {
	t.ok(await withExplorer(async () => {
		try { await opns_resolve(''); return false } catch (error) { return /domain string/.test(error.message) }
	}, async () => ({ shouldNotBeCalled: true })), 'empty domain rejected')
})

test('opns_resolver returns a verifiable signed resolution', async (t) => {
	await withKey(async (expectedPubKey) => {
		await withExplorer(async () => {
			const res = makeRes()
			await opns_resolver({ domain: DATA.domain }, res)
			t.deepEqual(res.body.opnsData, DATA)
			t.equal(res.body.pubKey, expectedPubKey)
			t.equal(res.body.endian, 'little')
			t.ok(verifies(DATA, res.body.pubKey, res.body.signature), 'ECDSA signature verifies over the response data')
		}, async (domain) => {
			t.equal(domain, DATA.domain)
			return DATA
		})
	})
})

test('opns_resolver 404 and error paths', async (t) => {
	await withKey(async () => {
		const missing = makeRes()
		await opns_resolver({}, missing)
		t.equal(missing.statusCode, 404)
		t.ok(/OPNS domain/.test(missing.body.error))

		await withExplorer(async () => {
			const nextError = await new Promise((resolve) => {
				const res = makeRes()
				opns_resolver({ domain: 'broken' }, res, resolve)
			})
			t.equal(nextError.message, 'explorer down')

			const fallback = makeRes()
			await opns_resolver({ domain: 'broken' }, fallback)
			t.equal(fallback.statusCode, 500)
			t.equal(fallback.body.error, 'explorer down')
		}, async () => { throw new Error('explorer down') })
	})
})

test('opns_resolver reports missing or invalid signing key', async (t) => {
	const saved = process.env.resolv_private
	await withExplorer(async () => {
		delete process.env.resolv_private
		const nextError = await new Promise((resolve) => opns_resolver({ domain: DATA.domain }, makeRes(), resolve))
		t.ok(/resolv_private/.test(nextError.message), 'missing key sent to next')

		process.env.resolv_private = 'not-a-key'
		const fallback = makeRes()
		await opns_resolver({ domain: DATA.domain }, fallback)
		t.equal(fallback.statusCode, 500)

		process.env.resolv_private = saved
	}, async () => DATA)
})

test('opns_serverPubKey matches the configured key', async (t) => {
	await withKey(async (expectedPubKey) => {
		const res = makeRes()
		await opns_serverPubKey({}, res)
		t.deepEqual(res.body, { pubKey: expectedPubKey })
	})

	const saved = process.env.resolv_private
	delete process.env.resolv_private
	const nextError = await new Promise((resolve) => opns_serverPubKey({}, makeRes(), resolve))
	t.ok(/resolv_private/.test(nextError.message))
	const fallback = makeRes()
	await opns_serverPubKey({}, fallback)
	t.equal(fallback.statusCode, 500)
	if (saved === undefined) delete process.env.resolv_private
	else process.env.resolv_private = saved
})

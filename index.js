import 'dotenv/config'
import ordexplorer from 'ordexplorer'
import { getServerKeyPair, signResolution } from './signing.js'

// Resolve OPNS Domains ( PoW Tokenized Domains )
export const opns_resolve = ( domain ) => {
	if (!domain || typeof domain != "string" || domain.length == 0) throw new Error("domain string needed as arg")
	return ordexplorer.opns.get(domain)
}

export const opns_resolver = async ( req, res, next ) => {
	const domain = req?.domain
	if (!domain) return res.status(404).json({ error: "Ask for an OPNS domain, and i'll tell you where it came and where it is" })

	try {
		const apiResponse = await opns_resolve(domain)
		return res.send({ opnsData: apiResponse, ...signResolution(apiResponse) })
	} catch (error) {
		if (next) return next(error)
		return res.status(500).json({ error: error.message })
	}
}

export const opns_serverPubKey = ( req, res, next ) => {
	try {
		return res.send({ pubKey: getServerKeyPair().pubKey.toString() })
	} catch (error) {
		if (next) return next(error)
		return res.status(500).json({ error: error.message })
	}
}

// 1Sat Stack OPNS API ( https://api.1sat.app/1sat/docs )
export * from './onesat.js'

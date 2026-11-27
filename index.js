import 'dotenv/config'
import ordexplorer from 'ordexplorer'
import { PrivKey, KeyPair, Ecdsa, Hash } from 'bsv2'

// Resolve OPNS Domains ( PoW Tokenized Domains )
export const opns_resolve = ( domain ) => {
	if (!domain || typeof domain != "string" || domain.length == 0) throw new Error("domain string needed as arg")
	return ordexplorer.opns.get(domain)
}

// The signing key is read on demand so importing this module never exits the process
const getServerKeyPair = () => {
	const privateKey = process.env.resolv_private
	if (!privateKey) throw new Error("Create a .env file with resolv_private=YOUR_KEY (private key in hex format)")
	return KeyPair.fromPrivKey(PrivKey.fromString(privateKey))
}

export const opns_resolver = async ( req, res, next ) => {
	const domain = req?.domain
	if (!domain) return res.status(404).json({ error: "Ask for an OPNS domain, and i'll tell you where it came and where it is" })

	try {
		const apiResponse = await opns_resolve(domain)
		const clave = getServerKeyPair()
		const pubKey = clave.pubKey.toString()
		const preImg = Buffer.from(JSON.stringify(apiResponse), "utf8")
		const hash = Hash.sha256(preImg)
		const firmaEcdsa = Ecdsa.sign(hash, clave, 'little')

		return res.send({
			opnsData: apiResponse,
			pubKey,
			signature: firmaEcdsa.toString(),
			endian: 'little'
		})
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

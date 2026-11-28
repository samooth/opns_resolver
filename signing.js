import 'dotenv/config'
import { PrivKey, KeyPair, Ecdsa, Hash } from 'bsv2'

// The signing key is read on demand so importing a module never exits the process
export const getServerKeyPair = () => {
	const privateKey = process.env.resolv_private
	if (!privateKey) throw new Error("Create a .env file with resolv_private=YOUR_KEY (private key in hex format)")
	return KeyPair.fromPrivKey(PrivKey.fromString(privateKey))
}

export const signResolution = (data) => {
	const clave = getServerKeyPair()
	const pubKey = clave.pubKey.toString()
	const preImg = Buffer.from(JSON.stringify(data), "utf8")
	const hash = Hash.sha256(preImg)
	const firmaEcdsa = Ecdsa.sign(hash, clave, 'little')

	return {
		pubKey,
		signature: firmaEcdsa.toString(),
		endian: 'little'
	}
}

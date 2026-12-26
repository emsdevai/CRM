// Server-only: the key pair that proves to Google, Apple and the others that a
// notification comes from this CRM. Worked out from the service key the server
// already holds, so there is nothing to set up. If that key is ever replaced, each
// device renews itself the next time the CRM is opened on it.
import { createECDH, createHash } from 'node:crypto'

export function pushKeys(): { publicKey: string; privateKey: string } | null {
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!serviceKey) return null
  const privateKey = createHash('sha256').update(`jb-push:${serviceKey}`).digest()
  const curve = createECDH('prime256v1')
  curve.setPrivateKey(privateKey)
  return { publicKey: curve.getPublicKey('base64url'), privateKey: privateKey.toString('base64url') }
}

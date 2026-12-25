// Generate fresh VAPID credentials locally. Treat the private JWK as a secret.
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const raw = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey));
console.log('RESCUE_VAPID_PUBLIC_KEY=' + raw.toString('base64url'));
console.log('RESCUE_VAPID_PRIVATE_JWK=' + JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)));

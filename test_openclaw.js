const WebSocket = require('ws');
const crypto = require('crypto');

// Cloudflare tunnel from user's logs
const WS_URL = 'wss://guaranteed-lincoln-bennett-ste.trycloudflare.com';
const TOKEN = '6af8908713a178ee9adff528fdedd3d1a432c617793ea0e4';

// 1. Generate Ed25519 Keypair
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');

// 2. Export keys to raw format
const pubRaw = publicKey.export({ type: 'spki', format: 'der' }).subarray(12); // Raw coords
const privRaw = privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(16);

// 3. Derive device ID (SHA-256 of raw public key)
const deviceId = crypto.createHash('sha256').update(pubRaw).digest('hex');
const pubHex = pubRaw.toString('hex');

console.log('--- GENERATED IDENTITY ---');
console.log('Public Key (hex):', pubHex);
console.log('Device ID (SHA256):', deviceId);
console.log('--------------------------\n');

const ws = new WebSocket(WS_URL);

ws.on('open', () => {
    console.log('Connected to Gateway...');
});

ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    console.log('Received:', msg);

    if (msg.event === 'connect.challenge') {
        const nonce = msg.payload.nonce;
        console.log('Got Challenge Nonce:', nonce);

        // Guesses for the signature payload format
        const payloadsToTest = [
            `v1|${deviceId}|${nonce}`,
            `v1|cli|${deviceId}|${nonce}`,
            `${nonce}`,
            `${deviceId}|${nonce}`,
            `v3|${deviceId}|${nonce}`,
            `${nonce}|${deviceId}`
        ];

        // Let's try the first guess. For actual brute force, we could reconnect.
        const stringToSign = payloadsToTest[0]; 
        console.log('Signing string:', stringToSign);
        
        let signatureBuf;
        try {
            signatureBuf = crypto.sign(null, Buffer.from(stringToSign, 'utf8'), privateKey);
        } catch(e) {
            console.error("Sign err", e);
        }
        const signatureHex = signatureBuf.toString('hex');
        const signedAt = Date.now();

        const connectReq = {
            type: "req",
            id: "auth-1",
            method: "connect",
            params: {
                minProtocol: 3,
                maxProtocol: 3,
                client: {
                    id: "cli",
                    version: "1.0.0",
                    platform: "node",
                    mode: "cli"
                },
                role: "operator",
                auth: { token: TOKEN },
                device: {
                    id: pubHex,
                    nonce: nonce,
                    publicKey: pubHex,
                    signature: signatureHex,
                    signedAt: signedAt
                }
            }
        };

        console.log('Sending payload:', JSON.stringify(connectReq, null, 2));
        ws.send(JSON.stringify(connectReq));
    }
});

ws.on('close', (code, reason) => {
    console.log('WebSocket Closed:', code, reason.toString());
});

ws.on('error', (err) => {
    console.error('WebSocket Error:', err);
});

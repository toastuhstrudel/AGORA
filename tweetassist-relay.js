/**
 * TweetAssist Secure Relay Server
 * 
 * Instructions for your Mini-PC Server:
 * 1. Install dependencies: `npm install ws`
 * 2. Run this server: `node tweetassist-relay.js`
 * 3. Point your Cloudflare Tunnel to port 8080: `cloudflared tunnel --url http://127.0.0.1:8080`
 * 
 * Your Chrome Extensions will connect to the Cloudflare URL, and your local AI Agents 
 * can just push messages directly to `ws://127.0.0.1:8080` from any Python or Node script!
 */

const WebSocket = require('ws');

// Configure what port the relay should listen on
const PORT = 8080;
const wss = new WebSocket.Server({ port: PORT });

console.log(`🚀 TweetAssist Relay Server starting on port ${PORT}...`);

wss.on('connection', (ws, req) => {
    const ip = req.socket.remoteAddress;
    console.log(`[+] Client connected from ${ip}`);

    // Welcome "Cheat Sheet" for AI Agents
    const welcome = {
        type: 'event',
        event: 'welcome',
        message: 'TweetAssist Bridge Active.',
        manual: 'Please read CONTROLLING_TWEETASSIST.md.',
        quick_commands: ['start-gemini-job', 'start-auto-scrape', 'get-status'],
        connected_clients: wss.clients.size
    };
    ws.send(JSON.stringify(welcome));

    ws.on('message', (message) => {
        let parsedMessage;
        try {
            parsedMessage = JSON.parse(message.toString());
        } catch(e) {
            console.log(`[!] Received non-JSON message from ${ip}`);
            return;
        }

        console.log(`[->] Broadcasting message:`, parsedMessage.action || parsedMessage.type || 'Unknown');

        // Broadcast to all OTHER connected clients natively
        wss.clients.forEach((client) => {
            if (client !== ws && client.readyState === WebSocket.OPEN) {
                client.send(message.toString());
            }
        });
    });

    ws.on('close', () => {
        console.log(`[-] Client disconnected from ${ip}`);
    });

    ws.on('error', (err) => {
        console.error(`[!] WebSocket Error from ${ip}:`, err.message);
    });
});

console.log(`✅ Server is successfully listening`);
console.log(`\nYour AI Agents can now send jobs by connecting to: ws://127.0.0.1:${PORT}`);
console.log(`Example payload: {"action": "start-gemini-job", "payload": {...}}`);

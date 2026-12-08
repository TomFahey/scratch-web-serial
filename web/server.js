const http = require('http');
const fs = require('fs');
const path = require('path');

const REQUESTED_PORT = process.env.PORT ? Number(process.env.PORT) : null;
const CANDIDATE_PORTS = REQUESTED_PORT
    ? [REQUESTED_PORT, 0]
    : [4173, 5173, 3000, 8888, 9000, 12345, 0];
const ROOT = path.resolve(__dirname, '..');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.hex': 'text/plain; charset=utf-8',
    '.bin': 'application/octet-stream',
    '.uf2': 'application/octet-stream',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.md': 'text/markdown; charset=utf-8'
};

function resolveRequestPath(urlPath) {
    const cleanPath = decodeURIComponent(urlPath.split('?')[0]);

    if (cleanPath === '/' || cleanPath === '/index.html') {
        return path.join(ROOT, 'web', 'index.html');
    }
    if (cleanPath.startsWith('/extension/')) {
        return path.join(ROOT, cleanPath.slice(1));
    }
    if (cleanPath.startsWith('/firmware/')) {
        return path.join(ROOT, cleanPath.slice(1));
    }
    return path.join(ROOT, 'web', cleanPath.slice(1));
}

const server = http.createServer((req, res) => {
    // Allow TurboWarp (https://turbowarp.org) to fetch the extension script via CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-cache');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    const filePath = resolveRequestPath(req.url || '/');

    // Prevent directory traversal outside workspace root
    if (!filePath.startsWith(ROOT)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
    }

    fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not found');
            return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': contentType });

        if (req.method === 'HEAD') {
            res.end();
            return;
        }

        fs.createReadStream(filePath).pipe(res);
    });
});

server.once('listening', () => {
    const boundPort = server.address().port;
    const baseUrl = `http://localhost:${boundPort}`;
    console.log('');
    console.log('  Web Serial Scratch — Local Companion Server');
    console.log('  -------------------------------------------');
    console.log(`  Companion UI & Flasher : ${baseUrl}`);
    console.log(`  micro:bit Extension    : ${baseUrl}/extension/microbit-webserial.js`);
    console.log(`  ESP32 Extension        : ${baseUrl}/extension/esp32-webserial.js`);
    console.log(`  Pico Extension         : ${baseUrl}/extension/pico-webserial.js`);
    console.log('');
});

function startServer(index = 0) {
    const port = CANDIDATE_PORTS[index];
    server.once('error', (err) => {
        if ((err.code === 'EACCES' || err.code === 'EADDRINUSE') && index + 1 < CANDIDATE_PORTS.length) {
            const nextPort = CANDIDATE_PORTS[index + 1];
            console.log(`  Port ${port} unavailable (${err.code}), trying ${nextPort === 0 ? 'an OS-assigned free port' : nextPort}...`);
            startServer(index + 1);
            return;
        }
        console.error(err);
        process.exit(1);
    });

    server.listen(port, '127.0.0.1');
}

startServer(0);

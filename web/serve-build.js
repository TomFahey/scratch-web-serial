const http = require('http');
const fs = require('fs');
const path = require('path');

const REQUESTED_PORT = process.env.PORT ? Number(process.env.PORT) : null;
const CANDIDATE_PORTS = REQUESTED_PORT
    ? [REQUESTED_PORT, 0]
    : [4174, 5174, 8081, 8889, 9001, 0];

const BUILD_DIR = path.resolve(__dirname, '..', 'turbowarp', 'scratch-gui', 'build');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.woff2': 'font/woff2',
    '.hex': 'text/plain; charset=utf-8',
    '.bin': 'application/octet-stream',
    '.uf2': 'application/octet-stream',
    '.map': 'application/json; charset=utf-8'
};

if (!fs.existsSync(BUILD_DIR)) {
    console.error(`Build folder not found: ${BUILD_DIR}`);
    console.error('Run "npm run build:editor" first.');
    process.exit(1);
}

const server = http.createServer((req, res) => {
    res.setHeader('Permissions-Policy', 'serial=(self), usb=(self)');
    res.setHeader('Cache-Control', 'no-cache');

    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/' || urlPath === '/editor') {
        urlPath = '/editor.html';
    }

    const filePath = path.join(BUILD_DIR, urlPath);
    if (!filePath.startsWith(BUILD_DIR)) {
        res.writeHead(403);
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
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        if (req.method === 'HEAD') {
            res.end();
            return;
        }
        fs.createReadStream(filePath).pipe(res);
    });
});

server.once('listening', () => {
    const port = server.address().port;
    console.log('');
    console.log('  Custom TurboWarp (Web Serial) — Local Static Server');
    console.log('  ----------------------------------------------------');
    console.log(`  Editor URL : http://localhost:${port}/editor.html`);
    console.log(`  Player URL : http://localhost:${port}/index.html`);
    console.log('');
});

function startServer(index = 0) {
    const port = CANDIDATE_PORTS[index];
    server.once('error', (err) => {
        if ((err.code === 'EACCES' || err.code === 'EADDRINUSE') && index + 1 < CANDIDATE_PORTS.length) {
            startServer(index + 1);
            return;
        }
        console.error(err);
        process.exit(1);
    });
    server.listen(port, '127.0.0.1');
}

startServer(0);

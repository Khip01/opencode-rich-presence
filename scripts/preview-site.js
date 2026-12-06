#!/usr/bin/env node

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "site");
const portIndex = process.argv.indexOf("--port");
const port = portIndex !== -1 ? Number(process.argv[portIndex + 1]) : 4173;
const host = "127.0.0.1";

if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("Invalid port. Use a value between 1 and 65535.");
    process.exit(2);
}

const MIME_TYPES = {
    ".css": "text/css; charset=utf-8",
    ".gif": "image/gif",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
};

function fileForRequest(pathname) {
    const decoded = decodeURIComponent(pathname);
    const clean = normalize(decoded).replace(/^([/\\])+/, "");
    const file = join(ROOT, clean);
    const root = normalize(ROOT + sep);
    if (!file.startsWith(root) && file !== normalize(ROOT)) return null;
    if (existsSync(file) && statSync(file).isFile()) return file;
    if (existsSync(join(file, "index.html"))) return join(file, "index.html");
    if (existsSync(`${file}.html`)) return `${file}.html`;
    return null;
}

const server = createServer((request, response) => {
    try {
        const pathname = new URL(request.url, `http://${request.headers.host || host}`).pathname;
        const file = fileForRequest(pathname);
        if (!file) {
            response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
            response.end("Not found\n");
            return;
        }
        response.writeHead(200, {
            "cache-control": "no-store",
            "content-type": MIME_TYPES[extname(file).toLowerCase()] || "application/octet-stream",
        });
        createReadStream(file).pipe(response);
    } catch (error) {
        response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
        response.end(`${error.message}\n`);
    }
});

server.listen(port, host, () => {
    console.log(`Site preview running at http://${host}:${port}/`);
    console.log(`Templates page: http://${host}:${port}/templates/`);
    console.log("Press Ctrl+C to stop the preview.");
});

function shutdown() {
    server.close(() => process.exit(0));
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

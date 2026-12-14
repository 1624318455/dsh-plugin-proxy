/**
 * Terminal demo for @memef1f1y/dsh-plugin-proxy — real dispatcher switching.
 *
 * Boots a local origin server, an HTTP proxy, and a SOCKS5 proxy, then walks
 * through live config edits, applying to the plugin's own createEngine the
 * same resolved config the Loader commits on a volatile update (the full
 * loader path is covered by scripts/boot-probe.mjs). Every fetch below is a
 * real globalThis.fetch through the real global dispatcher slot.
 *
 * Usage: node scripts/demo.mjs
 */

import http from 'node:http';
import net from 'node:net';
import { createEngine } from '../lib/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
const log = (line) => console.log(line);

/* ------------------------------------------------- local target + proxies */

const origin = http.createServer((req, res) => {
	res.writeHead(200, { 'content-type': 'application/json' });
	res.end(JSON.stringify({ ok: true }));
});
await listen(origin);
const originUrl = `http://127.0.0.1:${origin.address().port}/ping`;

const httpSeen = [];
const httpProxy = http.createServer((req, res) => {
	httpSeen.push(req.url);
	const target = new URL(req.url);
	const upstream = http.request(
		{ hostname: target.hostname, port: target.port, path: target.pathname, method: req.method, headers: req.headers },
		(up) => {
			res.writeHead(up.statusCode, up.headers);
			up.pipe(res);
		}
	);
	upstream.on('error', () => res.destroy());
	req.pipe(upstream);
});
await listen(httpProxy);

const socksSeen = [];
const socksProxy = net.createServer((socket) => {
	socket.on('error', () => socket.destroy());
	let phase = 0;
	socket.on('data', function onData(chunk) {
		if (phase === 0) {
			socket.write(Buffer.from([0x05, 0x00]));
			phase = 1;
			return;
		}
		socket.off('data', onData);
		const atyp = chunk[3];
		let host;
		let offset;
		if (atyp === 0x01) {
			host = `${chunk[4]}.${chunk[5]}.${chunk[6]}.${chunk[7]}`;
			offset = 8;
		} else if (atyp === 0x03) {
			const len = chunk[4];
			host = chunk.subarray(5, 5 + len).toString('utf8');
			offset = 5 + len;
		} else {
			host = '::1';
			offset = 20;
		}
		const port = chunk.readUInt16BE(offset);
		socksSeen.push(`${host}:${port}`);
		const upstream = net.connect(port, host, () => {
			socket.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
			upstream.pipe(socket);
			socket.pipe(upstream);
		});
		upstream.on('error', () => socket.destroy());
		socket.on('error', () => upstream.destroy());
	});
});
await listen(socksProxy);

const PROXY_A = `http://127.0.0.1:${httpProxy.address().port}`;
const PROXY_B = `socks5://127.0.0.1:${socksProxy.address().port}`;

/* ------------------------------------------------ live config → engine */

const engine = createEngine(console);

/**
 * Apply one config edit the way DSH does on a volatile update: the Loader
 * commits the new field values into the running reference and the plugin
 * re-applies them. No file write and no restart are involved.
 */
const applyFrom = (section) => {
	engine.apply({ ...section, exportEnv: false });
};

/* ------------------------------------------------------------ narration */

async function probe() {
	const httpBefore = httpSeen.length;
	const socksBefore = socksSeen.length;
	const response = await fetch(originUrl);
	const body = await response.json();
	const exit = httpSeen.length > httpBefore ? 'via HTTP proxy' : socksSeen.length > socksBefore ? 'via SOCKS5 proxy' : 'direct';
	log(`   fetch /ping → ${response.status} ${JSON.stringify(body)}   (${exit})`);
}

function banner(line) {
	log('');
	log(line);
}

/* --------------------------------------------------------------- scene */

log('▲ dsh-proxy demo — globalThis.fetch rerouted by live config edits');
banner('── config: mode: direct ───────────────────────────────────────');
applyFrom({ mode: 'direct' });
await probe();

banner(`── config: mode: manual, proxy: http://…:${httpProxy.address().port} ──`);
applyFrom({ mode: 'manual', proxy: PROXY_A });
await probe();

banner(`── config: mode: manual, proxy: socks5://…:${socksProxy.address().port} ──`);
applyFrom({ mode: 'manual', proxy: PROXY_B });
await probe();

banner('── config: mode: system  (env HTTP_PROXY → HTTP proxy) ──');
const savedNoProxy = process.env.NO_PROXY;
const savedNoProxyLower = process.env.no_proxy;
process.env.HTTP_PROXY = PROXY_A;
delete process.env.NO_PROXY;
delete process.env.no_proxy;
applyFrom({ mode: 'system' });
await probe();
delete process.env.HTTP_PROXY;
if (savedNoProxy !== undefined) process.env.NO_PROXY = savedNoProxy;
if (savedNoProxyLower !== undefined) process.env.no_proxy = savedNoProxyLower;

banner('── config: mode: manual, noProxy: 127.0.0.1 ─────────────────────');
applyFrom({ mode: 'manual', proxy: PROXY_A, noProxy: ['127.0.0.1'] });
await probe();

banner('── config: mode: direct ───────────────────────────────────────');
applyFrom({ mode: 'direct' });
await probe();

banner('───────────────────────────────────────────────────────────────');
log(`✓ ${httpSeen.length} requests via HTTP proxy · ${socksSeen.length} via SOCKS5 · 0 restarts`);
log('  edit the config (Settings card or the profile patch) — every outbound request follows instantly.');

engine.restore();
origin.close();
httpProxy.close();
socksProxy.close();
process.exit(0);

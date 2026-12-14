/**
 * Real-runtime probe for DSH ≥ 0.3. It creates a throwaway DSH home with a
 * copy of the shipped web profile, links this plugin into it, and boots the
 * profile with `--dump-config` twice:
 *
 *   1. the mounted row must appear as `dsh-proxy` with the package name;
 *   2. after writing `config: { mode, proxy }` into the profile patch, the
 *      composed entry must carry those live values.
 *
 * That is the composition contract this plugin relies on: a profile patch
 * edit is what the Settings card persists, and the Loader commits it into the
 * running Config reference on the next recomposition.
 *
 * Usage:
 *   DSH_NODE=/path/to/node24 DSH=/path/to/dsh/bin.js node scripts/boot-probe.mjs
 * Without DSH_* it uses `dsh` from PATH.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, symlinkSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DSH = process.env.DSH || 'dsh';
const DSH_NODE = process.env.DSH_NODE;
const PLUGIN_DIR = new URL('..', import.meta.url).pathname;
const HOME = '/tmp/dsh-proxy-boot-030';
const PROFILE = 'proxyprobe';
const PROFILE_DIR = join(HOME, 'profiles', PROFILE);

const run = (args, env = {}) => {
	const command = DSH_NODE
		? spawnSync(DSH_NODE, [DSH, ...args], { encoding: 'utf8', env: { ...process.env, DSH_HOME: HOME, ...env } })
		: spawnSync(DSH, args, { encoding: 'utf8', env: { ...process.env, DSH_HOME: HOME, ...env } });
	return { ...command, out: `${command.stdout ?? ''}${command.stderr ?? ''}` };
};

const fail = (message) => {
	console.error(`✗ ${message}`);
	process.exit(1);
};

rmSync(HOME, { recursive: true, force: true });
mkdirSync(HOME, { recursive: true });

// 1. Create the profile from the shipped web template (no boot).
const created = run(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config']);
if (created.status !== 0) fail(`cannot create the probe profile\n${created.out}`);

// 2. Link this checkout in as a bundle, without pnpm/network.
const manifestPath = join(PROFILE_DIR, 'package.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.dependencies = { '@memef1f1y/dsh-plugin-proxy': `link:${PLUGIN_DIR}` };
const bundles = new Set([...(manifest.dsh?.profile?.bundles ?? []), '@memef1f1y/dsh-plugin-proxy']);
manifest.dsh = { ...(manifest.dsh ?? {}), profile: { ...(manifest.dsh?.profile ?? {}), bundles: [...bundles] } };
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

const linked = join(PROFILE_DIR, 'node_modules', '@memef1f1y');
mkdirSync(linked, { recursive: true });
const linkPath = join(linked, 'dsh-plugin-proxy');
if (!existsSync(linkPath)) symlinkSync(PLUGIN_DIR, linkPath, 'dir');

// 3. The row must be composed with proxy off.
const quiet = run(['--profile', PROFILE, '--dump-config']);
if (quiet.status !== 0) fail(`profile does not compose\n${quiet.out}`);
if (!/id: dsh-proxy[\s\S]{0,160}name: '@memef1f1y\/dsh-plugin-proxy'/.test(quiet.out)) {
	fail(`dsh-proxy row missing from the composed config\n${quiet.out.slice(-2000)}`);
}
console.log('✓ dsh-proxy row composes in a real DSH profile');

// 4. The live config written by the card must reach the composed entry.
writeFileSync(
	join(PROFILE_DIR, 'cordis.patch.yml'),
	`- id: dsh-proxy\n  name: '@memef1f1y/dsh-plugin-proxy'\n  config:\n    mode: manual\n    proxy: http://127.0.0.1:9\n    noProxy:\n      - localhost\n`
);
const configured = run(['--profile', PROFILE, '--dump-config']);
if (configured.status !== 0) fail(`configured profile does not compose\n${configured.out}`);
const block = configured.out.match(/id: dsh-proxy[\s\S]*?(?=\n- id: |$)/)?.[0] ?? '';
for (const expected of ['mode: manual', 'proxy: http://127.0.0.1:9', 'localhost']) {
	if (!block.includes(expected)) fail(`live config ${JSON.stringify(expected)} missing from:\n${block}`);
}
console.log('✓ live profile config reaches the composed entry (mode: manual, proxy, noProxy)');
console.log(`  probe home: ${HOME}`);

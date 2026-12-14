import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

import { apply, PROXY_SETTINGS_NAMESPACE } from '../lib/index.js';

/* ------------------------------------------------------------ host channels */

/** Minimal fake cordis context recording what apply() subscribes and injects. */
function fakeCtx(services = {}) {
	const calls = { handlers: new Map(), injects: [], effects: [] };
	const ctx = {
		logger: { info() {}, error() {} },
		on(event, handler) {
			calls.handlers.set(event, handler);
		},
		inject(deps, callback) {
			calls.injects.push(deps);
			callback({ settings: services.settings, effect: fn => { const dispose = fn(); calls.effects.push(dispose); } });
		},
		effect(fn) {
			const dispose = fn();
			calls.effects.push(dispose);
		}
	};
	return { ctx, calls };
}

test('host: legacy releases keep the settings-section channel', () => {
	const installed = [];
	const settings = {
		installSection(ctx, namespace, schema, initial, options) {
			installed.push({ namespace, initial, options });
		}
	};
	const { ctx, calls } = fakeCtx({ settings });
	apply(ctx, { mode: 'direct' });
	assert.equal(installed.length, 1);
	assert.equal(installed[0].namespace, PROXY_SETTINGS_NAMESPACE);
	assert.equal(typeof installed[0].options.onChange, 'function');
	assert.ok(calls.injects.some(deps => deps.includes('settings')));
});

test('host: modern releases register the card policy instead of a section', () => {
	const configured = [];
	const settings = {
		configure(presentation) {
			configured.push(presentation);
			return () => {};
		}
	};
	const { ctx } = fakeCtx({ settings });
	apply(ctx, { mode: 'direct' });
	assert.deepEqual(configured, [{ auto: false }]);
});

test('host: live Config references are read again on loader/volatile-update', () => {
	const { ctx, calls } = fakeCtx({ settings: { configure: () => () => {} } });
	let mode = 'direct';
	const live = { get: () => ({ mode }) };
	apply(ctx, live);
	assert.ok(calls.handlers.has('loader/volatile-update'));
	// A volatile-only edit changes what the engine reads without a remount.
	mode = 'manual';
	assert.doesNotThrow(() => calls.handlers.get('loader/volatile-update')([['mode']]));
});

/* ---------------------------------------------------------- client channels */

const CLIENT = fileURLToPath(new URL('../lib/client.js', import.meta.url));

/** Load the hand-built client bundle with a minimal React stub. */
function loadClientBundle() {
	let entry;
	const React = {
		createElement: () => null,
		useState: () => [null, () => {}],
		useCallback: fn => fn,
		useSyncExternalStore: () => ({})
	};
	const window = { __ModuleLoader__: { load: loaded => { entry = loaded; } } };
	const sandbox = {
		window,
		console: { info() {}, warn() {}, error() {} },
		require: name => {
			if (name === 'react') return React;
			throw new Error(`unexpected module ${name}`);
		}
	};
	runInNewContext(readFileSync(CLIENT, 'utf8'), sandbox);
	assert.equal(entry.id, '@memef1f1y/dsh-plugin-proxy');
	return entry.factory(name => {
		if (name === 'react') return React;
		throw new Error(`unexpected module ${name}`);
	});
}

function fakeClientCtx(services) {
	const calls = { slotInjects: [], registers: [], injects: [], effects: [] };
	const ctx = {
		...services,
		get: name => services[name],
		inject(deps, callback) {
			calls.injects.push(deps);
			callback(services);
		},
		effect(fn) {
			calls.effects.push(fn());
		},
		locale: {
			register() {},
			bind: () => key => key
		},
		slots: {
			inject(name, callback) {
				calls.slotInjects.push(name);
				const result = callback();
				if (result && typeof result.next === 'function') {
					for (let step = result.next(); !step.done; step = result.next()) { /* drain generator */ }
				}
			},
			spec: () => ({ kind: 'keyed' }),
			register(options) {
				calls.registers.push(options);
				return () => {};
			}
		}
	};
	return { ctx, calls };
}

test('client: modern releases register a General Settings row over configForms', () => {
	const client = loadClientBundle();
	const forms = { get: id => ({ id }) };
	const { ctx, calls } = fakeClientCtx({ configForms: forms });
	client.apply(ctx);
	assert.deepEqual(calls.slotInjects, ['settings.general.item']);
	assert.equal(calls.registers.length, 1);
	assert.equal(calls.registers[0].id, 'dsh-proxy');
	assert.ok(calls.registers[0].inject().scope);
});

test('client: legacy releases register the plugin-configuration card', () => {
	const client = loadClientBundle();
	const scopeService = { bind: options => ({ bound: options.namespace }) };
	const { ctx, calls } = fakeClientCtx({ settingsScope: scopeService });
	client.apply(ctx);
	assert.deepEqual(calls.slotInjects, ['settings.plugin.item']);
	assert.equal(calls.registers.length, 1);
	assert.equal(calls.registers[0].key, 'dsh-proxy');
});

test('client: waits for whichever config provider the build ships', () => {
	const client = loadClientBundle();
	const { ctx, calls } = fakeClientCtx({});
	client.apply(ctx);
	assert.deepEqual(calls.injects.map(deps => deps[0]).sort(), ['configForms', 'settingsScope']);
});

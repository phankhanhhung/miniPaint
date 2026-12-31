// Use the same built package, Home shell and simulated Drive as ns walk.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const platform = process.env.NORTHSTAR_ROOT || resolve(import.meta.dirname, '../../../NorthStar');
const shellRoot = process.env.NORTHSTAR_TEST_SHELL || resolve(platform, 'packages/test-shell');
const { runWalk } = await import(pathToFileURL(resolve(shellRoot, 'src/index.mjs')));
const engines = await import(pathToFileURL(resolve(platform, 'packages/tools/src/browser.mjs')));
const folder = resolve(import.meta.dirname, '../dist/version');
const app = { folder, manifest: JSON.parse(readFileSync(resolve(folder, 'manifest.json'), 'utf8')) };
const desktop = await import(pathToFileURL(resolve(folder, 'walk.mjs')));

async function touch({ page, shell }) {
	const { check, until, drive } = shell;
	await shell.open('/minipaint/new');
	await shell.ready('output[data-state="new"]');
	const frame = async () => (await shell.in('iframe').elementHandle()).contentFrame();
	const f = await frame();
	const tap = selector => f.locator(selector).tap({ timeout: 6000 });
	await tap('#left_mobile_menu_button');
	await f.locator('#tools_container #text').waitFor();
	await tap('#tools_container #text');
	check('one tap opens the tools drawer and selecting Text closes it', await until(() => f.evaluate(() =>
		window.AppConfig.TOOL.name === 'text' && document.querySelector('#left_mobile_menu_button').getAttribute('aria-expanded') === 'false')));
	await f.locator('#canvas_minipaint').tap({ position: { x: 65, y: 110 } });
	await f.locator('#text_tool_keyboard_input:focus').waitFor({ state: 'attached', timeout: 6000 });
	await page.keyboard.insertText('Tiếng Việt');
	await shell.ready('output[data-state="dirty"]');
	await tap('#mobile_menu_button');
	await tap('#layer_duplicate');
	await f.waitForFunction(() => window.AppConfig.layers.length === 2);
	await tap('#mobile_menu_button');
	check('one touch duplicates exactly once and panels close', await until(() =>
		f.locator('#mobile_menu_button').getAttribute('aria-expanded').then(value => value === 'false')));
	await shell.in('[data-action="save"]').tap();
	await page.locator('.disk-name input').fill('Touch');
	await page.locator('.disk-foot button[type=submit]:enabled').tap();
	await shell.ready('output[data-state="saved"]');
	const file = await until(() => drive.files().find(item => item.name === 'Touch'));
	await shell.open('/minipaint/file-' + file.id);
	await shell.ready('output[data-state="saved"]');
	check('Drive restores both Vietnamese text layers', await (await frame()).evaluate(() => {
		const { layers } = window.AppConfig;
		return layers.length === 2 && layers.every(layer => layer.type === 'text' &&
			layer.data.flat().map(span => span.text).join('') === 'Tiếng Việt');
	}));
	const download = page.waitForEvent('download');
	await shell.in('[data-action="png"]').tap();
	const bytes = readFileSync(await (await download).path());
	check('touch export downloads a PNG', bytes.toString('hex', 0, 8) === '89504e470d0a1a0a');
}

async function run(name, mobile) {
	const label = name + (mobile ? ' touch' : ' desktop');
	let decoder;
	try {
		let walk = mobile ? { drive: true, walk: touch } : desktop;
		if (!mobile && name === 'webkit' && process.platform === 'win32') {
			decoder = await engines.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
			const avifDecoder = await decoder.newPage();
			walk = { ...desktop, walk: args => desktop.walk({ ...args, shell: { ...args.shell, avifDecoder } }) };
		}
		const launcher = {
			async launch({ executablePath, ...options }) {
				const browser = await engines[name].launch(name === 'chromium' ? { ...options, executablePath } : options);
				console.log(label, browser.version(), 'miniPaint', app.manifest.version);
				if (mobile) {
					const create = browser.newContext.bind(browser);
					browser.newContext = opts => create({ ...opts, viewport: { width: 390, height: 844 },
						deviceScaleFactor: 2, hasTouch: true, isMobile: name !== 'firefox' });
				}
				return browser;
			},
		};
		const result = await runWalk({ chromium: launcher, app, apps: [app], walk, say: console.log });
		console.log(label, result.passed.length, 'passed,', result.failed.length, 'failed in', result.seconds, 's');
		if (result.failed.length) process.exitCode = 1;
	} catch (error) {
		console.error(label, error);
		process.exitCode = 1;
	} finally {
		await decoder?.close();
	}
}

const selected = process.argv.slice(2);
for (const name of selected.length ? selected : ['chromium', 'firefox', 'webkit']) {
	await run(name, false);
	await run(name, true);
}

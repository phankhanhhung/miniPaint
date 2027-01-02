// Use the same built package, Home shell and simulated Drive as ns walk.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { contextWalk } from './context-walk.mjs';

const platform = process.env.NORTHSTAR_ROOT || resolve(import.meta.dirname, '../../../NorthStar');
const shellRoot = process.env.NORTHSTAR_TEST_SHELL || resolve(platform, 'packages/test-shell');
const { runWalk } = await import(pathToFileURL(resolve(shellRoot, 'src/index.mjs')));
const engines = await import(pathToFileURL(resolve(platform, 'packages/tools/src/browser.mjs')));
const folder = resolve(import.meta.dirname, '../dist/version');
const app = { folder, manifest: JSON.parse(readFileSync(resolve(folder, 'manifest.json'), 'utf8')) };
const desktop = await import(pathToFileURL(resolve(folder, 'walk.mjs')));

// Replay the native textarea mutations, including replacements of already
// committed letters. insertText('đà') by itself skips the failing path.
async function checkKeyboard(page, f, check, until) {
	const text = () => f.evaluate(() => window.AppConfig.layer.data
		.map(line => line.map(span => span.text).join('')).join('\n'));
	const type = edits => f.evaluate(edits => {
		const field = document.querySelector('#text_tool_keyboard_input:focus');
		for (const [remove, data, inputType = remove ? 'insertReplacementText' : 'insertText'] of edits) {
			const event = { bubbles: true, inputType, data };
			if (field.dispatchEvent(new InputEvent('beforeinput', { ...event, cancelable: true }))) {
				field.setRangeText(data, Math.max(0, field.selectionStart - remove), field.selectionEnd, 'end');
				field.dispatchEvent(new InputEvent('input', event));
			}
		}
	}, edits);
	await type([[0, 'd'], [1, 'đ'], [0, 'a'], [1, 'à'], [0, ' ']]);
	check('Gboard ddaf replaces committed letters once', await text() === 'đà ');
	await type([[0, 't'], [0, 'i'], [0, 'e'], [1, 'ê'], [0, 'n'], [0, 'g'], [3, 'ếng']]);
	check('rewrite the middle of tiếng including the trailing consonants', await text() === 'đà tiếng');
	await type([[1, '', 'deleteContentBackward']]);
	check('mobile deletion without keydown', await text() === 'đà tiến');
	await page.keyboard.press('Control+b');
	await type([[0, 'd'], [1, 'đ']]);
	check('replacing the first letter of a bold run preserves its formatting', await f.evaluate(() => {
		const spans = window.AppConfig.layer.data.flat();
		return !spans[0].meta.bold && spans.at(-1).text === 'đ' && spans.at(-1).meta.bold;
	}));

	await page.keyboard.press('Control+a');
	await page.keyboard.insertText('aa\n🙂!');
	await page.keyboard.press('ArrowLeft');
	await f.evaluate(() => document.activeElement.dispatchEvent(new CompositionEvent('compositionstart')));
	await type([[0, 'a', 'insertCompositionText'], [1, 'ă', 'insertCompositionText'], [1, 'ắ', 'insertCompositionText']]);
	await f.evaluate(() => {
		const field = document.activeElement;
		field.dispatchEvent(new CompositionEvent('compositionend', { data: 'ắ' }));
		field.dispatchEvent(new InputEvent('input', { data: 'ắ', inputType: 'insertFromComposition' }));
	});
	check('composition replaces in place before a suffix, including a final input', await text() === 'aa\n🙂ắ!');
	await page.keyboard.press('Control+z');
	check('undo removes a whole composition', await text() === 'aa\n🙂!');
	await page.keyboard.press('Control+y');
	await type([[1, 'ằ']]);
	check('redo restores the mobile replacement range', await text() === 'aa\n🙂ằ!');
	await page.keyboard.press('Control+a');
	await type([[0, 'Tie'], [1, 'ê'], [0, 'ng'], [3, 'ếng'], [0, ' Vie'], [1, 'ê'], [0, 't'], [2, 'ệt']]);
	check('replace all after composing', await text() === 'Tiếng Việt');

	// Only the top window sees an on-screen keyboard covering a sandbox.
	// Let the previous edit recalculate dynamic text bounds before comparing.
	await f.waitForFunction(() => !window.AppConfig.need_render);
	const canvas = f.locator('#canvas_minipaint');
	const initial = await canvas.boundingBox();
	const original = await f.evaluate(() => window.FileSave.export_as_json());
	const originalZoom = await f.evaluate(() => window.AppConfig.ZOOM * 100);
	const zoom = async percent => {
		await f.evaluate(percent => window.Layers.Base_gui.GUI_preview.zoom(percent), percent);
		await f.waitForFunction(() => !window.AppConfig.need_render);
	};
	const bottom = Math.round(initial.y + 125);
	const viewport = (height, offsetTop = 0) => page.evaluate(({ height, offsetTop }) => {
		const v = window.visualViewport;
		for (const [key, value] of Object.entries({ height, offsetTop })) {
			if (height === null) delete v[key];
			else Object.defineProperty(v, key, { configurable: true, value });
		}
		v.dispatchEvent(new Event('resize'));
		v.dispatchEvent(new Event('scroll'));
	}, { height, offsetTop });
	const visible = async limit => {
		const box = await canvas.boundingBox();
		const layer = await f.evaluate(() => {
			const { layer, ZOOM } = window.AppConfig;
			return { top: layer.y * ZOOM, bottom: (layer.y + layer.height) * ZOOM };
		});
		return box.y + layer.bottom <= limit && box.y + layer.top >= initial.y;
	};
	try {
		await viewport(bottom);
		check('keyboard leaves the active line visible', await until(() => visible(bottom)));
		await viewport(bottom - 55, 20);
		check('follow visual viewport resize and scroll', await until(() => visible(bottom - 35)));
		check('panning leaves project coordinates and content intact',
			await f.evaluate(() => window.FileSave.export_as_json()) === original);
		await zoom(30);
		check('the active line stays visible after zooming out', await until(() => visible(bottom - 35)));
	} finally {
		await zoom(originalZoom);
		await viewport(null);
	}
	check('closing keyboard resets the canvas', await until(async () =>
		Math.abs((await canvas.boundingBox()).y - initial.y) < 1));
}

async function touch({ page, shell }) {
	const { check, until, drive } = shell;
	await shell.open('/minipaint/new');
	await shell.ready('output[data-state="new"]');
	const frame = async () => (await shell.in('iframe').elementHandle()).contentFrame();
	const f = await frame();
	const layoutWidth = await f.evaluate(() => innerWidth);
	const outerWidth = (await shell.in('iframe').boundingBox()).width;
	check('touch editor uses the full iframe width', Math.abs(layoutWidth - outerWidth) <= 1);
	const tap = selector => f.locator(selector).tap({ timeout: 6000 });
	await tap('#left_mobile_menu_button');
	await f.locator('#tools_container #text').waitFor();
	await tap('#tools_container #text');
	check('one tap opens the tools drawer and selecting Text closes it', await until(() => f.evaluate(() =>
		window.AppConfig.TOOL.name === 'text' && document.querySelector('#left_mobile_menu_button').getAttribute('aria-expanded') === 'false')));
	await f.locator('#canvas_minipaint').tap({ position: { x: 65, y: 235 } });
	await f.locator('#text_tool_keyboard_input:focus').waitFor({ state: 'attached', timeout: 6000 });
	await checkKeyboard(page, f, check, until);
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
	await shell.in('.file-toggle').tap();
	await shell.ready('.file-actions:popover-open');
	const download = page.waitForEvent('download');
	await shell.in('[data-action="png"]').tap();
	check('export closes the File menu', await until(() => shell.in('.file-actions').isHidden()));
	const bytes = readFileSync(await (await download).path());
	check('touch export downloads a PNG', bytes.toString('hex', 0, 8) === '89504e470d0a1a0a');
}

async function run(name, mobile) {
	const label = name + (mobile ? ' touch' : ' desktop');
	let decoder;
	try {
		let walk = mobile ? { drive: true, walk: touch } : desktop;
		if (contextOnly) walk = { drive: true, walk: args => contextWalk(args, mobile) };
		if (!contextOnly && !mobile && name === 'webkit' && process.platform === 'win32') {
			decoder = await engines.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
			const avifDecoder = await decoder.newPage();
			walk = { ...desktop, walk: args => desktop.walk({ ...args, shell: { ...args.shell, avifDecoder } }) };
		}
		const launcher = {
			async launch({ executablePath, ...options }) {
				// Match the emulated phone's pixel ratio in Chrome's own process.
				// Chrome 159 otherwise halves the opaque iframe viewport on Windows.
				const scale = mobile && process.platform === 'win32' ? ['--force-device-scale-factor=2'] : [];
				const browser = await engines[name].launch(name === 'chromium'
					? { ...options, executablePath, args: [...(options.args || []), ...scale] } : options);
				console.log(label, browser.version(), 'miniPaint', app.manifest.version);
				if (mobile) {
					const create = browser.newContext.bind(browser);
					browser.newContext = opts => create({ ...opts, viewport: { width: 390, height: 844 },
						deviceScaleFactor: 2, hasTouch: true, isMobile: name !== 'firefox' });
				}
				return browser;
			},
		};
		const result = await runWalk({ chromium: launcher, app, apps: [app], walk, say: console.log,
			shots: contextOnly ? resolve(import.meta.dirname, '../.northstar/context', name) : undefined });
		console.log(label, result.passed.length, 'passed,', result.failed.length, 'failed in', result.seconds, 's');
		if (result.failed.length) process.exitCode = 1;
	} catch (error) {
		console.error(label, error);
		process.exitCode = 1;
	} finally {
		await decoder?.close();
	}
}

const contextOnly = process.argv.includes('--context');
const selected = process.argv.slice(2).filter(arg => arg !== '--context');
for (const name of selected.length ? selected : ['chromium', 'firefox', 'webkit']) {
	await run(name, false);
	await run(name, true);
}

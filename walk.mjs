import { readFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';

export const drive = true;
export const longest = 210000;
const KIND = 'northstar.minipaint.project';

export async function walk({ page, shell }) {
	const { check, until, drive } = shell;
	const button = key => shell.in('[data-action="' + key + '"]');
	const state = key => shell.ready('output[data-state="' + key + '"]');
	const editor = async () => (await shell.in('iframe').elementHandle()).contentFrame();
	const blocked = [];
	page.on('console', m => { if (m.text().includes('CORS policy')) blocked.push(m.text()); });
	await shell.open('/minipaint/new');
	await state('new');
	let frame = await editor();
	check('sandboxed editor loads', await frame.locator('#canvas_minipaint').isVisible());
	await shell.shot('new');
	await frame.evaluate(async () => {
		const canvas = document.createElement('canvas');
		canvas.width = 320;
		canvas.height = 240;
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = '#026eba';
		ctx.fillRect(0, 0, 220, 140);
		await window.miniPaint.open(canvas, { name: 'Biển.png' });
	});
	await state('dirty');
	await frame.locator('#layer_duplicate').click();
	await frame.waitForFunction(() => window.AppConfig.layers.length === 2);
	const original = await frame.evaluate(() => JSON.parse(window.FileSave.export_as_json()));
	const expected = original.data.map(d => d.data);
	check('layer controls are visible in the sandbox', await frame.locator('#layer_duplicate').evaluate(
		node => getComputedStyle(node).getPropertyValue('--icon').includes('data:image/svg+xml')));
	await frame.evaluate(() => window.focus());
	await page.keyboard.press('Control+s');
	const input = page.locator('.disk-name input');
	await input.waitFor();
	await page.keyboard.press('Escape');
	await state('dirty');
	check('cancelling the first save keeps changes and creates no file', drive.files().length === 0);
	await button('save').click();
	await input.fill('Biển xanh');
	await page.locator('.disk-foot button[type="submit"]').click();
	await state('saved');
	const file = await until(() => drive.files().find(f => f.kind === KIND));
	check('Ctrl+S writes a project to Drive', !!file, file);
	const data = JSON.parse(file.text);
	check('both editable layers and pixels reached Drive', data.layers.length === 2 &&
		data.data.every((d, index) => d.data === expected[index]) && data.info.width === 320 && data.info.height === 240);
	await shell.shot('saved');
	const path = '/minipaint/file-' + file.id;
	await shell.open(path);
	await state('saved');
	frame = await editor();
	const reopened = await frame.evaluate(() => JSON.parse(window.FileSave.export_as_json()));
	check('Drive round trip keeps both layers and exact PNG bytes', reopened.layers.length === 2 &&
		reopened.data.length === 2 && reopened.data.every((d, index) => d.data === expected[index]));
	const download = page.waitForEvent('download');
	await button('png').click();
	const png = await download;
	const bytes = await readFile(await png.path());
	check('PNG has the project name, signature and dimensions', png.suggestedFilename() === 'Biển xanh.png' &&
		bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' && bytes.readUInt32BE(16) === 320 && bytes.readUInt32BE(20) === 240);
	// Hold the background encoder across Save. A late draft must neither
	// block the explicit snapshot nor recreate a recovery entry after Save.
	await frame.evaluate(() => {
		const save = window.FileSave;
		const original = save.export_draft;
		save.export_draft = async function () {
			const json = await original.call(save);
			await new Promise(resolve => { window.releaseDraft = resolve; });
			save.export_draft = original;
			window.draftReturned = true;
			return json;
		};
	});
	await frame.locator('#layer_duplicate').click();
	await state('dirty');
	await frame.waitForFunction(() => typeof window.releaseDraft === 'function');
	await button('save').click();
	check('saving edits updates the same project without waiting for a draft', await until(() =>
		drive.files().length === 1 && JSON.parse(drive.text(file.id)).layers.length === 3));
	await state('saved');
	await frame.evaluate(() => window.releaseDraft());
	await frame.waitForFunction(() => window.draftReturned);
	await page.waitForTimeout(250);
	check('a superseded draft cannot recreate the saved project in recovery', await shell.disk(async (disk, kind) =>
		!(await disk.heldOf('northstar.minipaint').rows(kind)).some(row => row.value.name === 'Biển xanh'), KIND));
	const other = await shell.elsewhere();
	await other.open(path);
	await other.ready('output[data-state="saved"]');
	const otherFrame = await (await other.in('iframe').elementHandle()).contentFrame();
	check('a fresh browser sees the three layers', await otherFrame.evaluate(() => window.AppConfig.layers.length === 3));
	// A pending frame can run as Home hides the previous editor during a
	// route change. Three layers exercise the compositor's bitmap cache.
	check('a zero-size viewport keeps all three layers and restores the canvas', await otherFrame.evaluate(() => {
		const wrapper = document.getElementById('main_wrapper');
		const canvas = document.getElementById('canvas_minipaint');
		const display = wrapper.style.display;
		const paint = () => {
			window.dispatchEvent(new Event('resize'));
			window.Layers.render(true);
			return canvas.toDataURL();
		};
		const before = paint();
		let kept;
		try {
			wrapper.style.display = 'none';
			kept = paint() === before;
		} finally {
			wrapper.style.display = display;
		}
		return paint() === before && kept && before !== 'data:,' && window.AppConfig.layers.length === 3;
	}));
	const locked = drive.put('Tham khảo', KIND, file.text, { readOnly: true });
	await shell.open('/minipaint/file-' + locked);
	await state('readonly');
	check('read only disables editing and overwrite', await button('save').isDisabled() &&
		await shell.in('iframe').evaluate(node => node.inert) && drive.text(locked) === file.text);
	await button('copy').click();
	await input.fill('Bản sao');
	await page.locator('.disk-foot button[type="submit"]').click();
	await state('saved');
	check('a writable copy leaves the original alone', await until(() => drive.files().length === 3) &&
		drive.text(locked) === file.text && await button('save').isEnabled());
	await button('attach').click();
	await input.fill('Ảnh đã xuất.png');
	await page.locator('.disk-foot button[type="submit"]').click();
	check('PNG is a separate ordinary file', await until(() => drive.files().some(f => f.kind === 'file' && f.name === 'Ảnh đã xuất.png')));
	await button('import').click();
	await page.locator('.disk-row').filter({ hasText: 'Ảnh đã xuất.png' }).dblclick();
	await state('dirty');
	frame = await editor();
	check('importing the PNG starts a separate single-layer project',
		await frame.evaluate(() => window.AppConfig.layers.length === 1 && window.AppConfig.WIDTH === 320));
	const box = await frame.locator('#canvas_minipaint').boundingBox();
	await page.mouse.move(box.x + 20, box.y + 30);
	await page.mouse.down();
	await page.mouse.move(box.x + 95, box.y + 58, { steps: 10 });
	await page.mouse.up();
	const changed = await until(() => frame.evaluate(() => window.AppConfig.layers.some(l => l.type === 'brush')));
	check('painting a real stroke adds a brush layer', changed);
	page.once('dialog', dialog => dialog.accept());
	await button('new').click();
	await state('new');
	await shell.in('select').selectOption({ index: 1 });
	await state('dirty');
	frame = await editor();
	check('recovering a draft preserves brush strokes', await frame.evaluate(() => window.AppConfig.layers.some(l => l.type === 'brush')));
	await button('save').click();
	await input.fill('Phục hồi');
	await page.locator('.disk-foot button[type="submit"]').click();
	await state('saved');
	check('the recovered draft becomes a new project', await until(() => drive.files().some(f => f.name === 'Phục hồi' &&
		JSON.parse(f.text).layers.some(l => l.type === 'brush'))));
	await button('open').click();
	await page.locator('.disk-row').filter({ hasText: 'Biển xanh' }).dblclick();
	await page.waitForURL('**' + path);
	await state('saved');
	frame = await editor();
	drive.away = true;
	await frame.locator('#layer_duplicate').click();
	await state('dirty');
	await button('save').click();
	await state('waiting');
	check('offline work is queued and the server still has the old revision', JSON.parse(drive.text(file.id)).layers.length === 3);
	drive.away = false;
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	check('reconnection delivers the queued layers', await until(() => JSON.parse(drive.text(file.id)).layers.length === 4, 16000));
	await state('saved');
	drive.away = true;
	await frame.locator('#layer_duplicate').click();
	await state('dirty');
	await button('save').click();
	await state('waiting');
	drive.change(file.id, file.text);
	drive.away = false;
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	const conflict = await until(() => drive.files().find(f => f.id === file.id && f.beside.length > 0), 16000);
	check('concurrent offline edits survive beside the remote head', conflict &&
		drive.text(file.id) === file.text && JSON.parse(drive.text(file.id, conflict.beside[0])).layers.length === 5);
	await state('conflict');
	check('a conflicted file can only be saved as a copy', await button('save').isDisabled() && await button('copy').isEnabled());
	const corrupt = drive.put('Hỏng', KIND, '{"info":{}}');
	await shell.open('/minipaint/file-' + corrupt);
	await state('error');
	check('invalid project cannot overwrite the original', await button('save').isDisabled() &&
		drive.text(corrupt) === '{"info":{}}' && await shell.in('iframe').count() === 0);
	await regressions(page, shell, original);
	check('no blocked editor icons', !blocked.length, blocked[0]);
}

// Keep the cases in the actual sandbox, including the editor's own worker bundles.
async function regressions(page, shell, original) {
	const { drive, check, until } = shell;
	const button = key => shell.in('[data-action="' + key + '"]');
	const state = key => shell.ready('output[data-state="' + key + '"]');
	const frame = async () => (await shell.in('iframe').elementHandle()).contentFrame();
	const name = page.locator('.disk-name input');
	const submit = async value => {
		await name.fill(value);
		await page.locator('.disk-foot button[type="submit"]:enabled').click();
	};
	const save = async value => {
		await button('save').click();
		if (value) await submit(value);
		await state('saved');
	};
	const textOf = f => f.evaluate(() => window.AppConfig.layers.find(l => l.type === 'text')?.data
		.flat().map(s => s.text).join(''));
	for (const field of ['data', 'mask']) {
		const damaged = structuredClone(original);
		const bytes = Buffer.from(original.data[0].data.split(',')[1], 'base64');
		const tag = field === 'data' ? bytes.indexOf('IDAT') : bytes.lastIndexOf('IDAT');
		const end = tag + 4 + bytes.readUInt32BE(tag - 4);
		// Break either the zlib header or its trailing Adler-32, then repair the chunk CRC.
		// A signature/CRC check alone must not allow this document to open.
		if (field === 'data') bytes[tag + 4] = 0;
		else bytes[end - 1] ^= 1;
		bytes.writeUInt32BE(crc32(bytes.subarray(tag, end)), end);
		damaged.data[0][field] = 'data:image/png;base64,' + bytes.toString('base64');
		const json = JSON.stringify(damaged);
		const id = drive.put('Broken ' + field, KIND, json);
		await shell.open('/minipaint/file-' + id);
		await state('error');
		check('broken ' + field + ' cannot be overwritten', await button('save').isDisabled() &&
			await button('copy').isDisabled() && !await shell.in('iframe').count() && drive.text(id) === json);
		if (field === 'data') drive.put('Broken source.png', 'file', bytes);
	}
	const masked = structuredClone(original);
	masked.data[0].mask = original.data[0].data;
	const id = drive.put('Mask', KIND, JSON.stringify(masked));
	await shell.open('/minipaint/file-' + id);
	await state('saved');
	let f = await frame();
	const maskPixels = () => f.evaluate(() => {
		const mask = window.AppConfig.layers.find(l => l.mask).mask;
		const ctx = mask.getContext('2d');
		return [ctx.getImageData(5, 5, 1, 1).data[3], ctx.getImageData(300, 200, 1, 1).data[3]];
	});
	const alpha = await maskPixels();
	await f.locator('#layer_duplicate').click();
	await state('dirty');
	await save();
	await shell.open('/minipaint/file-' + id);
	await state('saved');
	f = await frame();
	check('valid mask alpha survives editing and reopening', alpha.join() === '255,0' &&
		(await maskPixels()).join() === alpha.join() && JSON.parse(drive.text(id)).data.some(d => d.mask));

	await button('import').click();
	await page.locator('.disk-row').filter({ hasText: 'Broken source.png' }).dblclick();
	await state('error');
	check('a corrupt PNG import leaves the open project and its mask intact',
		!f.isDetached() && (await maskPixels()).join() === alpha.join() && await button('save').isEnabled());

	await button('new').click();
	await state('new');
	f = await frame();
	await f.evaluate(() => window.Layers.Base_gui.GUI_tools.activate_tool('text'));
	const box = await f.locator('#canvas_minipaint').boundingBox();
	await page.mouse.click(box.x + 100, box.y + 75);
	await f.locator('#text_tool_keyboard_input:focus').waitFor({ state: 'attached' });
	await page.keyboard.insertText('Test 123');
	await state('dirty');
	await save('Typing');
	const saved = drive.files().find(row => row.name === 'Typing');
	check('initial text is saved', saved?.text.includes('Test 123'));
	await page.mouse.dblclick(box.x + 119, box.y + 80);
	await f.locator('#text_tool_keyboard_input:focus').waitFor({ state: 'attached' });
	await page.keyboard.insertText('XYZ789');
	await state('dirty');
	const edited = await textOf(f);
	check('typing in an existing layer immediately marks the project dirty', edited.includes('XYZ789') &&
		!drive.text(saved.id).includes('XYZ789'));
	// The automatic draft must not end the current composition or commit an undo step.
	await f.evaluate(() => {
		const input = document.querySelector('#text_tool_keyboard_input');
		// Touch devices keep the whole layer in the textarea. Desktop uses
		// an empty field. In both cases the IME only replaces its own range.
		const start = input.selectionStart;
		input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
		for (const value of ['V', 'Vi', 'Việ']) {
			input.setRangeText(value, start, input.selectionEnd, 'end');
			input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: value }));
		}
	});
	const checkpoint = await until(() => shell.disk(async (disk, kind) => {
		const rows = await disk.heldOf('northstar.minipaint').rows(kind);
		return rows.some(row => row.value.json.includes('XYZ789Việ'));
	}, KIND));
	check('the background draft contains live Vietnamese composition before leaving', checkpoint);
	await f.evaluate(() => {
		const input = document.querySelector('#text_tool_keyboard_input');
		input.setRangeText('Việt', input.selectionEnd - 'Việ'.length, input.selectionEnd, 'end');
		input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Việt' }));
	});
	const actual = await textOf(f);
	check('a draft during IME does not duplicate the composition', actual === edited.replace('XYZ789', 'XYZ789Việt'));
	const locale = page.locator('.topbar select').first();
	await locale.selectOption('en');
	await shell.ready('[data-action="save"]:text-is("Save")');
	await state('dirty');
	// The iframe receives the locale on a MessagePort after Home updates its labels.
	check('changing Home language keeps the active editor and text',
		await until(() => !f.isDetached() && f.evaluate(() => document.documentElement.lang === 'en')) &&
		await textOf(f) === actual);
	await locale.selectOption('vi');
	await shell.ready('[data-action="save"]:text-is("Lưu")');
	let warned = false;
	page.once('dialog', async dialog => { warned = true; await dialog.accept(); });
	await button('new').click();
	await state('new');
	const drafts = shell.in('select');
	await until(async () => (await drafts.locator('option').count()) > 1);
	await drafts.selectOption({ label: await drafts.locator('option').filter({ hasText: 'Typing' }).first().textContent() });
	await state('dirty');
	f = await frame();
	check('leaving a text edit warns and restores an independent, complete draft', warned &&
		await textOf(f) === actual && drive.text(saved.id) === saved.text);
	await save('Recovered typing');
	check('the recovered text saves as a new Drive file', !!await until(() => drive.files().some(
		row => row.name === 'Recovered typing' && row.text.includes('XYZ789Việt') && row.id !== saved.id)));

	// Reload immediately, while the picker is open and before the draft timer.
	// A real navigation destroys both the current editor and its message port.
	const typed = drive.files().find(row => row.name === 'Recovered typing');
	const acceptLeave = dialog => dialog.accept();
	page.on('dialog', acceptLeave);
	await f.locator('#layer_duplicate').click();
	await state('dirty');
	await button('attach').click();
	await name.waitFor();
	await page.reload({ waitUntil: 'domcontentloaded' });
	await state('saved');
	const recovery = drafts.locator('option').filter({ hasText: typed.name }).first();
	await drafts.selectOption({ label: await recovery.textContent() });
	await state('dirty');
	f = await frame();
	const restored = await f.evaluate(() => window.AppConfig.layers.map(layer => layer.data.flat().map(span => span.text).join('')));
	check('reload at PNG picker restores both Vietnamese layers and keeps the original',
		restored.length === 2 && restored.every(text => text === actual) && drive.text(typed.id) === typed.text);

	await shell.open('/minipaint/file-' + id);
	page.off('dialog', acceptLeave);
	await state('saved');
	const peer = await shell.another();
	await peer.goto(page.url());
	const remote = peer.locator('.app-root[data-app="northstar.minipaint"]');
	await remote.locator('output[data-state="saved"]').waitFor();
	await button('copy').click();
	await name.waitFor();
	await remote.frameLocator('iframe').locator('#layer_duplicate').click();
	await remote.locator('output[data-state="dirty"]').waitFor();
	await remote.locator('[data-action="save"]').click();
	await remote.locator('output[data-state="saved"]').waitFor();
	await page.keyboard.press('Escape');
	await state('conflict');
	check('cancelling a copy replays concurrent Drive changes', await button('save').isDisabled() &&
		await button('copy').isEnabled() && JSON.parse(drive.text(id)).layers.length === 4);
	await peer.close();
	await shell.open('/minipaint/file-' + id);
	await state('saved');
	await button('attach').click();
	await name.waitFor();
	await page.keyboard.press('Escape');
	await shell.ready('[data-png="cancelled"]');
	check('cancelling PNG export keeps the project saved', await shell.in('output').getAttribute('data-state') === 'saved');
	drive.away = true;
	await button('attach').click();
	await submit('Queued.png');
	await shell.ready('[data-png="waiting"]');
	check('queued PNG has an independent receipt while offline', !drive.files().some(row => row.name === 'Queued.png') &&
		await shell.in('output').getAttribute('data-state') === 'saved');
	drive.away = false;
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	check('the queued PNG is delivered once after reconnect', await until(() =>
		drive.files().filter(row => row.name === 'Queued.png').length === 1, 16000));
	await shell.ready('[data-png="saved"]');
	check('Home confirms the queued attachment independently', await shell.in('output').getAttribute('data-state') === 'saved');

	await button('new').click();
	await state('new');
	f = await frame();
	await f.evaluate(async () => {
		const c = document.createElement('canvas');
		c.width = 48;
		c.height = 32;
		const ctx = c.getContext('2d');
		ctx.fillStyle = '#026eba';
		ctx.fillRect(0, 0, 24, 32);
		ctx.fillStyle = '#ec2917';
		ctx.fillRect(24, 0, 24, 32);
		await window.miniPaint.open(c, { name: 'Artwork.png' });
	});
	await state('dirty');
	await f.locator('#layer_duplicate').click();
	await f.waitForFunction(() => window.AppConfig.layers.length === 2);
	check('worker tests run in an opaque frame with two layers', await f.evaluate(() => self.origin === 'null'));
	for (const type of ['PNG', 'JPG', 'WEBP', 'AVIF', 'PSD']) {
		const raw = await f.evaluate(async format => {
			const blob = await window.miniPaint.export({ type: format });
			return Array.from(new Uint8Array(await blob.arrayBuffer()));
		}, type);
		const bytes = Buffer.from(raw);
		const decode = async ({ type, raw }) => {
			const image = await createImageBitmap(new Blob([Uint8Array.from(raw)], { type: 'image/' + type.toLowerCase() }));
			const canvas = document.createElement('canvas');
			canvas.width = image.width;
			canvas.height = image.height;
			const ctx = canvas.getContext('2d');
			ctx.drawImage(image, 0, 0);
			const pixel = x => ctx.getImageData(x, 16, 1, 1).data;
			const valid = image.width === 48 && image.height === 32 && pixel(8)[2] > pixel(8)[0] && pixel(40)[0] > pixel(40)[2];
			image.close();
			return valid;
		};
		// Playwright WebKit on Windows cannot decode AVIF. The matrix runner
		// decodes the bytes it exported in an independent Chromium process.
		const decoder = type === 'AVIF' && shell.avifDecoder ? shell.avifDecoder : f;
		const signatures = {
			PNG: bytes.toString('hex', 0, 8) === '89504e470d0a1a0a',
			JPG: bytes.toString('hex', 0, 3) === 'ffd8ff',
			WEBP: bytes.toString('ascii', 8, 12) === 'WEBP',
			AVIF: bytes.toString('ascii', 4, 12) === 'ftypavif',
			PSD: bytes.toString('ascii', 0, 4) === '8BPS',
		};
		check(type + ' export preserves the artwork', signatures[type] &&
			(type === 'PSD' || await decoder.evaluate(decode, { type, raw })));
		if (type !== 'AVIF') drive.put('Import.' + type, 'file', bytes);
	}
	await checkWorkers(page, shell, f);
	page.once('dialog', dialog => dialog.accept());
	await button('new').click();
	await state('new');
	for (const type of ['PNG', 'JPG', 'WEBP', 'PSD']) {
		await button('import').click();
		await page.locator('.disk-row').filter({ hasText: 'Import.' + type }).dblclick();
		await state('dirty');
		await save('Opened ' + type);
		const file = await until(() => drive.files().find(row => row.name === 'Opened ' + type));
		await shell.open('/minipaint/file-' + file.id);
		await state('saved');
		f = await frame();
		const roundTrip = await f.evaluate(() => {
			const { WIDTH, HEIGHT, layers } = window.AppConfig;
			return [WIDTH, HEIGHT, layers.length];
		});
		check(type + ' import, save and reopen keep dimensions and layers', roundTrip.join() ===
			(type === 'PSD' ? '48,32,2' : '48,32,1'), roundTrip);
	}

	// Back from a pending PNG picker used to swallow the 900 ms draft timer.
	const source = drive.files().find(row => row.name === 'Opened PSD');
	const path = '/minipaint/file-' + source.id;
	await page.locator('a[href="/"]').first().click();
	await page.locator('a[href="' + path + '"]').first().click();
	await state('saved');
	f = await frame();
	await f.locator('#layer_duplicate').click();
	await state('dirty');
	await button('attach').click();
	await name.waitFor();
	await page.waitForTimeout(1200);
	await page.goBack();
	await page.waitForURL(url => url.pathname === '/');
	const hasDraft = await until(() => shell.disk(async (disk, kind) => {
		const rows = await disk.heldOf('northstar.minipaint').rows(kind);
		return rows.some(row => row.value.name === 'Opened PSD' && JSON.parse(row.value.json).layers.length === 3);
	}, KIND), 4000);
	check('Back during PNG export retains the latest editable draft', hasDraft && drive.text(source.id) === source.text);
	if (hasDraft) {
		await shell.open('/minipaint/new');
		await state('new');
		const option = drafts.locator('option').filter({ hasText: 'Opened PSD' }).first();
		await drafts.selectOption({ label: await option.textContent() });
		await state('dirty');
		f = await frame();
		check('the PNG picker draft reopens independently with all layers', await f.evaluate(() =>
			window.AppConfig.layers.length === 3) && drive.text(source.id) === source.text);
	}
}

async function checkWorkers(page, { check, until }, f) {
	const warnings = [];
	page.on('console', message => { if (/Filter workers|using main thread/i.test(message.text())) warnings.push(message.text()); });
	// Listen for actual replies, including engines where Playwright does not expose worker events.
	await f.evaluate(() => {
		window.replies = 0;
		window.Worker = class extends Worker {
			constructor(...args) {
				super(...args);
				this.addEventListener('message', () => window.replies++);
			}
		};
	});
	const download = page.waitForEvent('download', { timeout: 12000 });
	await f.evaluate(() => window.Layers.Base_gui.modules['file/save'].save_action({
		name: 'frames', type: 'GIF', layers: 'All', quality: 90, delay: 100,
	}));
	const file = await download;
	const gif = await readFile(await file.path());
	// gif.js pads the last encoder page with zeroes after the trailer.
	check('GIF worker exports two frames', file.suggestedFilename() === 'frames.gif' && gif.toString('ascii', 0, 6) === 'GIF89a' &&
		gif.readUInt16LE(6) === 48 && gif.readUInt16LE(8) === 32 &&
		gif.toString('latin1').split('\x21\xf9\x04').length === 3 && /;\x00*$/.test(gif.toString('latin1')));
	for (const type of ['BMP', 'TIFF', 'JSON']) {
		const [download] = await Promise.all([page.waitForEvent('download', { timeout: 12000 }),
			f.evaluate(type => window.Layers.Base_gui.modules['file/save'].save_action({
				name: 'Artwork', type, layers: 'All', quality: 90,
			}), type)]);
		const data = await readFile(await download.path());
		const valid = type === 'JSON' ? JSON.parse(data).layers.length === 2 :
			type === 'BMP' ? data.toString('ascii', 0, 2) === 'BM' && data.readUint32LE(2) === data.length &&
				data.readInt32LE(18) === 48 && data.readInt32LE(22) === -32 &&
				data.toString('hex', 122, 126) === 'ba6e02ff' && data.subarray(-4).toString('hex') === '1729ecff' :
				['49492a00', '4d4d002a'].includes(data.toString('hex', 0, 4));
		check(type + ' downloads via Save as', valid && download.suggestedFilename().toLowerCase() === 'artwork.' + type.toLowerCase());
	}
	check('BMP decodes with correct orientation, colour and alpha', await f.evaluate(async () => {
		const c = document.createElement('canvas');
		c.width = 3;
		c.height = 129;
		const ctx = c.getContext('2d');
		ctx.fillStyle = '#ff00ff';
		ctx.fillRect(1, 0, 1, 1);
		ctx.fillStyle = 'rgba(0,0,255,0.5)';
		ctx.fillRect(1, 128, 1, 1);
		const blob = await window.Layers.Base_gui.modules['file/save'].encode(c, 'BMP', 1);
		const image = await createImageBitmap(blob);
		ctx.clearRect(0, 0, 3, 129);
		ctx.drawImage(image, 0, 0);
		image.close();
		const px = y => ctx.getImageData(1, y, 1, 1).data;
		return px(0).join() === '255,0,255,255' && px(1)[3] === 0 && px(128)[2] === 255 &&
			Math.abs(px(128)[3] - 128) <= 1;
	}));
	await f.evaluate(async () => {
		const c = document.createElement('canvas');
		c.width = 320;
		c.height = 240;
		const ctx = c.getContext('2d');
		ctx.fillStyle = '#1057cc';
		ctx.fillRect(0, 0, 320, 240);
		ctx.fillStyle = '#dc151d';
		ctx.fillRect(120, 90, 10, 10);
		await window.miniPaint.open(c, { name: 'spot.png' });
		window.replies = 0;
		await window.Layers.Base_gui.GUI_tools.activate_tool('remove');
	});
	const remove = f.locator('#tools_container #remove');
	check('Vietnamese tooltips are active', (await remove.getAttribute('title')).includes('Xóa vật thể') &&
		(await f.locator('#tools_container #heal').getAttribute('title')).includes('Cọ phục hồi'));
	const pixel = () => f.evaluate(() => {
		const ctx = document.querySelector('#canvas_minipaint').getContext('2d');
		return [...ctx.getImageData(125, 95, 1, 1).data];
	});
	const before = await until(async () => {
		const rgba = await pixel();
		return rgba[0] > 170 && rgba[2] < 75 && rgba;
	});
	await f.locator('#canvas_minipaint').click({ position: { x: 126, y: 96 } });
	const removed = await until(async () => (await pixel())[2] > 150 &&
		await f.evaluate(() => window.replies > 0 && !window.Layers.Base_gui.GUI_tools.tools_modules.remove.object.busy));
	check('Classic Remove replaces a red spot with blue pixels via a worker', !!before && removed, [before, await pixel()]);
	await f.evaluate(async () => {
		window.replies = 0;
		await window.Layers.Base_gui.modules['effects/solarize'].solarize();
	});
	check('filter worker returns changed pixels without synchronous fallback',
		await until(async () => (await pixel())[0] > 200 && await f.evaluate(() => window.replies > 0)) &&
		warnings.length === 0, warnings);
}

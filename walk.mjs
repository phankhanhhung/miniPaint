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
	await frame.locator('#layer_duplicate').click();
	await state('dirty');
	await button('save').click();
	check('saving edits updates the same project', await until(() =>
		drive.files().length === 1 && JSON.parse(drive.text(file.id)).layers.length === 3));
	await state('saved');
	const other = await shell.elsewhere();
	await other.open(path);
	await other.ready('output[data-state="saved"]');
	const otherFrame = await (await other.in('iframe').elementHandle()).contentFrame();
	check('a fresh browser sees the three layers', await otherFrame.evaluate(() => window.AppConfig.layers.length === 3));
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
		const tag = bytes.indexOf('IDAT');
		const end = tag + 4 + bytes.readUInt32BE(tag - 4);
		// Corrupt the DEFLATE header but keep the chunk checksum correct.
		// A signature/CRC check alone must not allow this document to open.
		bytes[tag + 4] = 0;
		bytes.writeUInt32BE(crc32(bytes.subarray(tag, end)), end);
		damaged.data[0][field] = 'data:image/png;base64,' + bytes.toString('base64');
		const json = JSON.stringify(damaged);
		const id = drive.put('Broken ' + field, KIND, json);
		await shell.open('/minipaint/file-' + id);
		await state('error');
		check('broken ' + field + ' cannot be overwritten', await button('save').isDisabled() &&
			await button('copy').isDisabled() && !await shell.in('iframe').count() && drive.text(id) === json);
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
		input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
		for (const value of ['V', 'Vi', 'Việ']) {
			input.value = value;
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
		input.value = 'Việt';
		input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: input.value }));
	});
	const actual = await textOf(f);
	check('a draft during IME does not duplicate the composition', actual.includes('XYZ789Việt') &&
		!actual.includes('ViệViệt'));
	const locale = page.locator('.topbar select').first();
	await locale.selectOption('en');
	await shell.ready('[data-action="save"]:text-is("Save")');
	await state('dirty');
	check('changing Home language keeps the active editor and text', !f.isDetached() &&
		await textOf(f) === actual && await f.evaluate(() => document.documentElement.lang === 'en'));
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

	await shell.open('/minipaint/file-' + id);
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
		const result = await f.evaluate(async format => {
			const blob = await window.miniPaint.export({ type: format });
			const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
			if (format === 'PSD') return { bytes };
			const image = await createImageBitmap(blob);
			const canvas = new OffscreenCanvas(image.width, image.height);
			const ctx = canvas.getContext('2d');
			ctx.drawImage(image, 0, 0);
			const pixel = x => ctx.getImageData(x, 16, 1, 1).data;
			const valid = image.width === 48 && image.height === 32 && pixel(8)[2] > pixel(8)[0] && pixel(40)[0] > pixel(40)[2];
			image.close();
			return { bytes, valid };
		}, type);
		const bytes = Buffer.from(result.bytes);
		check(type + ' export preserves the artwork', type === 'PSD' ? bytes.toString('ascii', 0, 4) === '8BPS' : result.valid);
		if (type !== 'AVIF') drive.put('Import.' + type, 'file', bytes);
	}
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
}

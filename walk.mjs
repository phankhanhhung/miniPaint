import { readFile } from 'node:fs/promises';

export const drive = true;
export const longest = 130000;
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
	check('no blocked editor icons', !blocked.length, blocked[0]);
}

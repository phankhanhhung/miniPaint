import assert from 'node:assert/strict';

// Firefox can embed per-profile metadata in a newly encoded PNG. Compare
// Drive's original bytes before reopening and the decoded RGBA pixels after.
function pixels(frame) {
	return frame.evaluate(() => Promise.all(window.AppConfig.layers.filter(l => l.type === 'image').map(async layer => {
		const canvas = document.createElement('canvas');
		canvas.width = layer.link.width;
		canvas.height = layer.link.height;
		const ctx = canvas.getContext('2d');
		ctx.drawImage(layer.link, 0, 0);
		const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
		const hash = await crypto.subtle.digest('SHA-256', rgba);
		return [layer.id, layer.x, layer.y, canvas.width, canvas.height, [...new Uint8Array(hash)]];
	})));
}

export async function contextWalk({ page, shell }, mobile) {
	page.setDefaultTimeout(6000);
	const errors = [];
	page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
	const { check, drive } = shell;
	await shell.open('/minipaint/new');
	await shell.ready('output[data-state="new"]');
	const editor = async () => (await shell.in('iframe').elementHandle()).contentFrame();
	const f = await editor();
	const canvas = f.locator('#canvas_minipaint');
	const menu = f.locator('#ns-context');
	const snapshot = () => f.evaluate(() => window.FileSave.export_as_json());
	// Browser touch input also generates touchend and the compatibility click
	// on release. Dispatching pointer events alone misses accidental commands.
	const touch = mobile && page.context().browser().browserType().name() === 'chromium'
		? await page.context().newCDPSession(page) : null;
	const send = (type, points = []) => touch.send('Input.dispatchTouchEvent', {
		type, touchPoints: points.map(([x, y], id) => ({ x, y, id })),
	});
	if (!mobile) {
		// Home still owns the keyboard on the first secondary click. Do not
		// focus the iframe from the test to make Escape work.
		await shell.in('[data-action="save"]').focus();
		await canvas.click({ button: 'right' });
		await menu.waitFor();
		check('first context menu receives keyboard focus', await f.evaluate(() => document.hasFocus()));
		await page.keyboard.press('Escape');
		await menu.waitFor({ state: 'hidden', timeout: 1800 });
		check('Escape from first open returns to the editor', await f.evaluate(() => document.hasFocus()));
	}
	const cmd = id => menu.locator('[data-command="' + id + '"]');
	const right = async locator => {
		await locator.click({ button: 'right' });
		await menu.waitFor();
	};
	const key = async value => {
		await f.evaluate(() => window.focus());
		await page.keyboard.press(value);
	};
	const layers = count => f.waitForFunction(n => window.AppConfig.layers.length === n && !window.State.running_actions, count, { timeout: 5000 });
	const bounds = () => menu.evaluate(node => {
		const box = node.getBoundingClientRect();
		return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight &&
			node.scrollWidth <= node.clientWidth + 1 && [...node.querySelectorAll('button')].every(b => b.scrollWidth <= b.clientWidth + 1);
	});
	if (touch) {
		const box = await f.locator('#main_wrapper').boundingBox();
		const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
		const before = await snapshot();
		await send('touchStart', [[x - 70, y]]);
		for (let i = 1; i <= 14; i++) await send('touchMove', [[x - 70 + i * 10, y + 40 * Math.sin(i / 3)]]);
		await send('touchEnd');
		await shell.ready('output[data-state="dirty"]');
		const stroke = await snapshot();
		check('one finger paints a brush stroke', stroke !== before && await f.evaluate(() => window.AppConfig.layer.type === 'brush'));
		const zoom = () => f.evaluate(() => window.AppConfig.ZOOM);
		const initial = await zoom();
		for (const [from, to] of [[40, 80], [80, 40]]) {
			await send('touchStart', [[x - from, y]]);
			await page.waitForTimeout(145);
			await send('touchStart', [[x - from, y], [x + from, y]]);
			for (let i = 1; i <= 8; i++) {
				const r = from + (to - from) * i / 8;
				await send('touchMove', [[x - r, y], [x + r, y]]);
			}
			await send('touchEnd');
			const expected = to > from ? 2 * initial : initial;
			check('pinch to ' + expected + ' preserves brush data', Math.abs(await zoom() - expected) < .01 &&
				!await menu.count() && await snapshot() === stroke);
		}
		await shell.in('[data-action="save"]').tap();
		await page.locator('.disk-name input').fill('Pinch');
		await page.locator('.disk-foot button[type=submit]:enabled').tap();
		await shell.ready('output[data-state="saved"]');
		const file = await shell.until(() => drive.files().find(item => item.name === 'Pinch'));
		const fresh = await shell.elsewhere();
		await fresh.open('/minipaint/file-' + file.id);
		await fresh.ready('output[data-state="saved"]');
		const restored = await (await fresh.in('iframe').elementHandle()).contentFrame();
		check('fresh Drive open restores every brush point', await restored.evaluate(() => window.FileSave.export_as_json()) === stroke);
		await page.bringToFront();
	}
	await f.evaluate(async () => {
		const image = document.createElement('canvas');
		image.width = 320;
		image.height = 240;
		const ctx = image.getContext('2d');
		ctx.fillStyle = '#036fc1';
		ctx.fillRect(20, 20, 250, 180);
		await window.miniPaint.open(image, { name: 'Biển.png' });
	});
	await shell.ready('output[data-state="dirty"]');
	if (mobile) {
		const before = await snapshot();
		const hold = async (target, cancel) => {
			await target.scrollIntoViewIfNeeded();
			assert(await shell.until(() => target.evaluate(el => {
				const rect = el.getBoundingClientRect();
				return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
			})), 'hold target must be reachable, including below the layers toolbar');
			if (touch) {
				const box = await target.boundingBox();
				const x = box.x + box.width / 2, y = box.y + box.height / 2;
				await send('touchStart', [[x, y]]);
				if (cancel) await send('touchStart', [[x, y], [x + 30, y]]);
				await page.waitForTimeout(650);
				await send('touchEnd');
				return;
			}
			// Firefox and WebKit have no CDP touch input.
			await target.evaluate(async (element, cancel) => {
				const rect = element.getBoundingClientRect();
				const send = (type, pointerId) => element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true,
					pointerType: 'touch', isPrimary: pointerId === 10, pointerId,
					clientX: rect.x + rect.width / 2 + (pointerId - 10) * 20, clientY: rect.y + rect.height / 2 }));
				send('pointerdown', 10);
				if (element.closest('#layers')) element.dispatchEvent(new PointerEvent('pointermove', {
					bubbles: true, pointerType: 'mouse', pointerId: 1, clientX: 1, clientY: 1,
				}));
				if (cancel) send('pointerdown', 11);
				await new Promise(resolve => setTimeout(resolve, 560));
				if (cancel) send('pointerup', 11);
				send('pointerup', 10);
			}, cancel);
		};
		await hold(canvas, true);
		check('two fingers never open the menu', await menu.count() === 0);
		await hold(canvas, false);
		await menu.waitFor();
		check('long press does not paint and fits mobile', await bounds() && before === await snapshot());
		await shell.shot('touch');
		await menu.locator('.ns-context-header button').tap();
		check('dismiss without changing the drawing', !await menu.count() && before === await snapshot());
		await hold(canvas, false);
		await cmd('layer/duplicate.via_copy').tap();
		await layers(2);
		check('one tap runs the command once', !await menu.count());
		await f.locator('#mobile_menu_button').tap();
		const duplicate = await snapshot();
		await hold(f.locator('#layers .item[data-id] .layer_name').last(), false);
		await menu.waitFor();
		check('layer hold opens its own menu without executing a command on release',
			await bounds() && await cmd('layer/rename.rename').isVisible() && duplicate === await snapshot());
		await cmd('layer/lock.toggle').tap();
		check('touch command targets only the pressed row', await shell.until(() => f.evaluate(() =>
			window.AppConfig.layer.locked && window.AppConfig.layers.filter(l => l.locked).length === 1)));
		check('no touch exceptions', !errors.length, errors);
		return;
	}
	await key('v');
	const active = () => f.evaluate(() => window.AppConfig.layer.id);
	const initial = await active();
	await key('Control+j');
	await layers(2);
	const duplicate = await active();
	const other = f.locator('#layers .item[data-id="' + initial + '"]');
	await f.locator('#ns-layer-menu').click();
	check('visible layer menu opens for the active layer', await cmd('layer/rename.rename').isVisible());
	await key('Escape');
	await right(other);
	check('Vietnamese menu shows real shortcuts', (await cmd('layer/rename.rename').innerText()).includes('Đổi tên') &&
		(await cmd('layer/merge.merge').innerText()).includes('Ctrl+E'));
	await shell.shot('layer-vi');
	await key('Escape');
	check('cancel keeps active layer', await active() === duplicate && !await menu.count());
	await right(other);
	await cmd('layer/rename.rename').click();
	await f.locator('#pop_data_name').fill('Mặt biển');
	await f.locator('[data-id="popup_ok"]').click();
	await f.waitForFunction(() => window.AppConfig.layer.name === 'Mặt biển');
	check('rename targets the clicked row', await active() === initial);
	await key('F2');
	await f.locator('#pop_data_name').waitFor();
	await f.locator('#pop_data_name').press('x');
	await f.locator('#pop_data_name').press('b');
	check('rename field owns letter shortcuts', await f.locator('#pop_data_name').inputValue() === 'xb' &&
		await f.evaluate(() => window.AppConfig.TOOL.name === 'select'));
	await key('Escape');
	await right(other);
	await cmd('layer/lock.toggle').click();
	await right(other);
	check('locked layer has no enabled delete', await cmd('layer/delete.delete').isDisabled());
	await cmd('layer/lock.toggle').click();
	await f.locator('#layers .item[data-id="' + duplicate + '"] .layer_name').click({ modifiers: ['Control'] });
	await right(other);
	check('multi-selection shows alignment, not single-layer rename', await cmd('layer/align.center').isVisible() &&
		!await cmd('layer/rename.rename').count());
	await cmd('layer/group.group').click();
	await layers(3);
	check('group keeps both children', await f.evaluate(() => {
		const group = window.AppConfig.layers.find(l => l.type === 'group');
		return group && window.AppConfig.layers.filter(l => l.parent_id === group.id).length === 2;
	}));
	await key('Control+z');
	await layers(2);
	await other.locator('.layer_name').click();
	await other.locator('.layer_name').focus();
	await key('Shift+F10');
	await menu.waitFor();
	await key('End');
	check('keyboard navigates to last layer command', await cmd('layer/delete.delete').evaluate(el => el === document.activeElement));
	await key('Escape');
	await right(f.locator('#tools_container #pencil'));
	await cmd('tool/brush').click();
	await f.waitForFunction(() => window.AppConfig.TOOL.name === 'brush');
	await right(canvas);
	await shell.shot('brush-vi');
	await menu.locator('[data-field=preset]').selectOption('Soft Round');
	await menu.locator('[data-field=size]').fill('27');
	await key('Enter');
	await key('Escape');
	await key('5');
	await key('7');
	check('brush preset, size and keyboard opacity', await f.evaluate(() => {
		const a = window.AppConfig.TOOL.attributes;
		return a.hardness.value === 0 && a.size === 27 && a.opacity.value === 57;
	}));
	await key('d');
	await key('x');
	check('Edit and the shortcut share the same swap command', await f.evaluate(() =>
		window.Shortcuts.get_label('edit/colors.swap') === 'X'));
	check('swap foreground and background', await f.evaluate(() => window.AppConfig.COLOR.toLowerCase() === '#ffffff'));
	await key('x');
	await key('v');
	await key('Control+a');
	await right(canvas);
	await cmd('stroke').click();
	await layers(3);
	await key('Control+z');
	await layers(2);
	check('selection stroke is reversible', await f.evaluate(() => window.Selection.has_selection()));
	await key('Control+d');
	await right(canvas);
	await cmd('copy').click();
	const beforePaste = await f.evaluate(() => window.AppConfig.layer.id);
	await right(canvas);
	await cmd('paste').click();
	await layers(3);
	check('paste respects transparent margins', await f.evaluate(id => {
		const current = window.AppConfig.layer;
		return current.id !== id && current.x === 20 && current.y === 20;
	}, beforePaste));
	await key('Control+z');
	await layers(2);
	await key('Control+Shift+z');
	await layers(3);
	check('paste supports undo and redo', await active() !== beforePaste);
	await key('Control+z');
	await layers(2);
	await key('s');
	await canvas.click({ button: 'right' });
	check('clone keeps sample gesture', !await menu.count());
	await key('v');
	if (!await f.evaluate(() => window.AppConfig.ruler_active)) await key('Control+r');
	await right(f.locator('#ruler_top'));
	await cmd('millimetres').click();
	await right(f.locator('#ruler_left'));
	check('both rulers share units', await cmd('millimetres').getAttribute('aria-checked') === 'true');
	await cmd('lock-guides').click();
	await key('t');
	await right(canvas);
	check('text options include font, size and style', await menu.locator('[data-field="font"]').isVisible() &&
		await menu.locator('[data-field="size"]').isVisible() && await cmd('italic').isVisible());
	await key('Escape');
	await key('v');
	await right(other);
	await cmd('layer/mask.add').click();
	check('mask action creates a real mask', await shell.until(() => f.evaluate(() => !!window.AppConfig.layer.mask)));
	await key('Control+z');
	check('undo removes only the mask', await shell.until(() => f.evaluate(() => !window.AppConfig.layer.mask && window.AppConfig.layers.length === 2)));
	for (const lang of ['en', 'vi']) {
		await page.locator('.topbar select').first().selectOption(lang);
		await f.waitForFunction(l => document.documentElement.lang === l, lang);
		for (const width of [1440, 390, 320]) {
			await page.setViewportSize({ width, height: 740 });
			await f.waitForFunction(w => innerWidth <= w, width);
			await right(canvas);
			check(lang + ' menu fits ' + width, await bounds() && (await cmd('layer/new.new').innerText()).includes(lang === 'en' ? 'New layer' : 'Lớp mới'));
			await shell.shot('canvas-' + width + '-' + lang);
			await key('Escape');
		}
	}
	await page.setViewportSize({ width: 1360, height: 820 });
	await right(other);
	await cmd('layer/duplicate.via_copy').click();
	await layers(3);
	const wanted = JSON.parse(await snapshot());
	const expectedPixels = await pixels(f);
	await shell.in('[data-action="save"]').click();
	await page.locator('.disk-name input').fill('UX1');
	await page.locator('.disk-foot button[type=submit]').click();
	await shell.ready('output[data-state="saved"]');
	const file = await shell.until(() => drive.files().find(item => item.name === 'UX1'));
	assert.deepEqual(JSON.parse(file.text).data, wanted.data);
	check('saved project contains each original PNG byte for byte', wanted.data.length === 3);
	const fresh = await shell.elsewhere();
	await fresh.open('/minipaint/file-' + file.id);
	await fresh.ready('output[data-state="saved"]');
	const restored = await (await fresh.in('iframe').elementHandle()).contentFrame();
	const actual = await restored.evaluate(() => JSON.parse(window.FileSave.export_as_json()));
	assert.deepEqual(actual.layers.map(l => [l.name, l.id, l.order]), wanted.layers.map(l => [l.name, l.id, l.order]));
	assert.deepEqual(await pixels(restored), expectedPixels);
	check('Drive restores layer names, order and exact RGBA pixels', actual.data.length === wanted.data.length);
	await restored.locator('#tools_container #text').click();
	const area = restored.locator('#canvas_minipaint');
	await area.click({ position: { x: 50, y: 70 } });
	await restored.locator('#text_tool_keyboard_input:focus').waitFor({ state: 'attached', timeout: 4000 });
	await fresh.page.keyboard.insertText('Tiếng Việt x50');
	await fresh.page.keyboard.press('Control+a');
	await area.click({ button: 'right', position: { x: 50, y: 70 } });
	await restored.locator('#ns-context [data-command=bold]').click();
	check('text menu preserves Vietnamese text and applies bold', await shell.until(() => restored.evaluate(() => {
		const spans = window.AppConfig.layer.data.flat();
		return spans.map(s => s.text).join('') === 'Tiếng Việt x50' && spans.every(s => s.meta.bold);
	})));
	check('no editor exceptions', !errors.length, errors);
}

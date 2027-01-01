const { test, expect } = require('@playwright/test');
const h = require('./helpers.js');

test('idle stops, view changes coalesce and document changes win', async ({ page }) => {
	const report = await h.open_app(page);
	const result = await page.evaluate(async () => {
		const layers = window.Layers, config = window.AppConfig, gui = layers.Base_gui;
		const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
		const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		await pause(250);
		const calls = {};
		for (const [owner, key] of [[layers, 'render'], [layers, 'render_main'], [layers, 'render_preview'],
			[gui.GUI_layers, 'update_thumbnails'], [gui.GUI_object, 'update']]) {
			const original = owner[key];
			owner[key] = function (...args) {
				calls[key] = (calls[key] || 0) + 1;
				return original.apply(this, args);
			};
		}
		await pause(300);
		const idle = { ...calls };
		for (let i = 0; i < 8; i++) gui.GUI_preview.move_view(i, i);
		await settle();
		const view = { ...calls };
		config.need_render = true;
		gui.GUI_preview.move_view(0, 0);
		await settle();
		const mixed = { ...calls };
		layers.pause_render();
		layers.pause_render();
		config.need_render = true;
		layers.resume_render();
		await settle();
		const paused = { ...calls };
		layers.resume_render();
		await settle();
		const resumed = { ...calls };
		const selection = layers.Selection;
		const mask = selection.Mask.create_mask(5, 5, 16, 16);
		mask.data.fill(255);
		selection.set_mask(mask);
		await settle();
		const offset = selection.ants_offset;
		await pause(260);
		const animated = offset !== selection.ants_offset;
		selection.set_mask(null);
		await settle();
		const before = calls.render;
		await pause(260);
		return { idle, view, mixed, paused, resumed, animated, after: calls.render - before };
	});
	expect(result.idle).toEqual({});
	expect(result.view).toEqual({ render: 1, render_main: 1 });
	expect(result.mixed).toMatchObject({ render_main: 2, render_preview: 1, update_thumbnails: 1, update: 1 });
	expect(result.paused).toEqual(result.mixed);
	expect(result.resumed.render_main).toBe(3);
	expect(result.animated).toBe(true);
	expect(result.after).toBe(0);
	expect(report.errors).toEqual([]);
});

test('ruler pointer strips match a clean redraw at fractional pixel ratios', async ({ page }) => {
	const report = await h.open_app(page);
	const mismatches = await page.evaluate(() => {
		const ruler = window.Layers.View_ruler;
		let errors = 0;
		for (const dpr of [1, 1.5, 2]) for (const vertical of [false, true]) {
			const canvas = document.createElement('canvas');
			canvas.width = (vertical ? 24 : 320) * dpr;
			canvas.height = (vertical ? 320 : 24) * dpr;
			const settings = { dpr, color: '#7e7e7e', font: '10px Arial', factor: 1, integer: true };
			const scale = { length: 320, thickness: 24, start: -5, size: 260, scale: 1 };
			const snapshot = () => canvas.toDataURL();
			for (const pointer of [0, 23.3, 67, 23.3, 319.9, 320, null]) {
				ruler.update_axis(canvas, { ...scale, pointer }, vertical, settings);
				const cached = snapshot();
				ruler.scales.delete(canvas);
				ruler.update_axis(canvas, { ...scale, pointer }, vertical, settings);
				if (cached !== snapshot()) errors++;
			}
		}
		return errors;
	});
	expect(mismatches).toBe(0);
	expect(report.errors).toEqual([]);
});

test('draft freezes metadata, reuses unchanged pixels and retries failed PNG encoding', async ({ page }) => {
	const report = await h.open_app(page);
	const result = await page.evaluate(async () => {
		const save = window.FileSave;
		const image = document.createElement('canvas');
		image.width = image.height = 4;
		image.getContext('2d').fillRect(0, 0, 2, 3);
		const mask = document.createElement('canvas');
		mask.width = mask.height = 4;
		const metadata = { layers: [{ id: 7, params: { value: 1 } }], images: [{ id: 7, link: image, width: 4, height: 4, mask }] };
		const original = save.get_document_data;
		const toBlob = HTMLCanvasElement.prototype.toBlob;
		let encoded = 0, fail = false;
		HTMLCanvasElement.prototype.toBlob = function (...args) {
			encoded++;
			if (fail) return args[0](null);
			return toBlob.apply(this, args);
		};
		save.get_document_data = () => metadata;
		try {
			const pending = save.export_draft();
			metadata.layers[0].params.value = 2;
			const one = JSON.parse(await pending);
			const two = JSON.parse(await save.export_draft());
			const cached = encoded;
			const next = document.createElement('canvas');
			next.width = next.height = 4;
			metadata.images[0].link = next;
			fail = true;
			let refused = false;
			try { await save.export_draft(); } catch { refused = true; }
			fail = false;
			const recovered = JSON.parse(await save.export_draft());
			return { frozen: one.layers[0].params.value, changed: two.layers[0].params.value,
				cached, encoded, refused, saved: one.data[0].data === two.data[0].data,
				replaced: recovered.data[0].data !== one.data[0].data,
				mask: one.data[0].mask.startsWith('data:image/png;base64,') && one.data[0].mask === recovered.data[0].mask };
		} finally {
			save.get_document_data = original;
			HTMLCanvasElement.prototype.toBlob = toBlob;
		}
	});
	expect(result).toEqual({ frozen: 1, changed: 2, cached: 2, encoded: 4, refused: true, saved: true, replaced: true, mask: true });
	expect(report.errors).toEqual([]);
});

test('offscreen draft and normal export preserve the same translucent image pixels', async ({ page }) => {
	const report = await h.open_app(page);
	const result = await page.evaluate(async () => {
		const image = document.createElement('canvas');
		image.width = 93;
		image.height = 65;
		const ctx = image.getContext('2d');
		ctx.fillStyle = 'rgba(222,81,44,.72)';
		ctx.fillRect(3, 0, 70, 54);
		ctx.fillStyle = '#31afe9';
		ctx.fillRect(12, 7, 48, 27);
		const img = new Image();
		img.src = image.toDataURL();
		await img.decode();
		const save = window.FileSave, original = save.get_document_data;
		save.get_document_data = () => ({ layers: [{ id: 1 }], images: [{ id: 1, link: img, width: 93, height: 65 }] });
		async function pixels(json) {
			const source = new Image();
			source.src = JSON.parse(json).data[0].data;
			await source.decode();
			ctx.clearRect(0, 0, 93, 65);
			ctx.drawImage(source, 0, 0);
			return ctx.getImageData(0, 0, 93, 65).data;
		}
		try {
			const expected = await pixels(save.export_as_json());
			const actual = await pixels(await save.export_draft());
			return expected.some(x => x > 0) && expected.every((x, i) => actual[i] === x);
		} finally {
			save.get_document_data = original;
		}
	});
	expect(result).toBe(true);
	expect(report.errors).toEqual([]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KIND, imageType, readProject, writeProject } from './project.mjs';

const base = { info: { width: 32, height: 20, version: '5.0.1' }, layers: [{ id: 1, type: 'brush', render_function: ['brush', 'render'] }], data: [] };
const json = JSON.stringify(base);

test('editable vectors and Unicode names are preserved', () => {
	const project = structuredClone(base);
	project.layers[0].name = 'Bờ biển';
	assert.deepEqual(readProject(JSON.stringify(project)), project);
});

test('reject invalid dimensions, external image URLs, unsafe render calls and missing pixels', () => {
	for (const edit of [
		{ info: { ...base.info, width: 0 } },
		{ info: { ...base.info, version: '6.0.0' } },
		{ info: { ...base.info, width: 40000, height: 40000 } },
		{ layers: [] },
		{ layers: [base.layers[0], base.layers[0]] },
		{ layers: [{ id: 1, type: 'image' }] },
		{ data: [{ id: 1, mask: 'https://example.com/external.png' }] },
		{ layers: [{ id: 1, type: 'brush', render_function: ['brush', 'constructor'] }] },
	]) assert.throws(() => readProject(JSON.stringify({ ...base, ...edit })));
	assert.throws(() => readProject('{"__proto__":{}}'));
});

test('only recognize supported image extensions', () => {
	assert.equal(imageType('Đồ họa.jpeg'), 'image/jpeg');
	assert.equal(imageType('Ảnh.JpG'), 'image/jpeg');
	assert.equal(imageType('Image.psd'), 'image/vnd.adobe.photoshop');
	for (const name of ['Text.txt', 'png', 'map.svg', 'png.constructor', 'x.png.js']) assert.equal(imageType(name), undefined);
});

test('a first save uses the chosen location, a cancelled one never creates a file', async () => {
	const place = { store: 'company', folder: 'Thiết kế', at: 'folder' };
	const disk = {
		async pickPlace(name) { return { name: name + ' 2', place }; },
		async create(name, kind, bytes, options) {
			assert.equal(name, 'Biển 2');
			assert.equal(kind, KIND);
			assert.equal(new TextDecoder().decode(bytes), json);
			assert.equal(options.place, place);
			return { id: 'test' };
		},
	};
	assert.equal((await writeProject(disk, json, null, 'Biển')).id, 'test');
	assert.equal(await writeProject({ pickPlace: async () => null }, json, null, 'Biển'), null);
});

test('use only the opened revision and never silently retry a conflict or overwrite other kinds', async () => {
	const file = { kind: KIND, id: 'work', revision: 31 };
	let count = 0;
	const disk = {
		async save(id, bytes, revision) {
			count++;
			assert.equal(id, file.id);
			assert.equal(revision, file.revision);
			assert.equal(new TextDecoder().decode(bytes), json);
			throw new Error('stale');
		},
	};
	await assert.rejects(writeProject(disk, json, file, 'x'), /stale/);
	for (const changes of [{ readOnly: true }, { twoVersions: true }, { kind: 'file' }]) {
		await assert.rejects(writeProject(disk, json, { ...file, ...changes }, 'x'), /Write refused/);
	}
	await assert.rejects(writeProject(disk, '{}', file, 'x'), /Invalid project/);
	assert.equal(count, 1);
});

import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { KIND, imageType, readProject, writeProject } from './project.mjs';

const base = { info: { width: 32, height: 20, version: '5.0.1' }, layers: [{ id: 1, type: 'brush', render_function: ['brush', 'render'] }], data: [] };
const json = JSON.stringify(base);

test('editable vectors and Unicode names are preserved', async () => {
	const project = structuredClone(base);
	project.layers[0].name = 'Bờ biển';
	assert.deepEqual(await readProject(JSON.stringify(project)), project);
});

test('reject invalid dimensions, external image URLs, unsafe render calls and missing pixels', async () => {
	for (const edit of [
		{ info: { ...base.info, width: 0 } },
		{ info: { ...base.info, version: '6.0.0' } },
		{ info: { ...base.info, width: 40000, height: 40000 } },
		{ layers: [] },
		{ layers: [base.layers[0], base.layers[0]] },
		{ layers: [{ id: 1, type: 'image' }] },
		{ data: [{ id: 1, mask: 'https://example.com/external.png' }] },
		{ layers: [{ id: 1, type: 'brush', render_function: ['brush', 'constructor'] }] },
	]) await assert.rejects(readProject(JSON.stringify({ ...base, ...edit })));
	await assert.rejects(readProject('{"__proto__":{}}'));
});

test('only recognize supported image extensions', () => {
	assert.equal(imageType('Đồ họa.jpeg'), 'image/jpeg');
	assert.equal(imageType('Ảnh.JpG'), 'image/jpeg');
	assert.equal(imageType('Image.psd'), 'image/vnd.adobe.photoshop');
	for (const name of ['Text.txt', 'png', 'map.svg', 'png.constructor', 'x.png.js']) assert.equal(imageType(name), undefined);
});

test('reject truncated, damaged or orphaned PNGs before touching Drive, including masks', async () => {
	const header = 'data:image/png;base64,';
	const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
	const good = header + png.toString('base64');
	const make = image => JSON.stringify({
		...base, layers: [{ id: 1, type: 'image' }], data: [{ id: 1, data: good, mask: good, ...image }],
	});
	assert.equal((await readProject(make({}))).data[0].mask, good);
	const broken = Buffer.from(png);
	broken[43] ^= 1;
	let writes = 0;
	const disk = { async save() { writes++; } };
	for (const key of ['data', 'mask']) {
		for (const bytes of [png.subarray(0, 21), png.subarray(0, -12), broken]) {
			const project = make({ [key]: header + bytes.toString('base64') });
			await assert.rejects(readProject(project), /PNG/);
			await assert.rejects(writeProject(disk, project, { id: 'work', kind: KIND, revision: 2 }), /PNG/);
		}
	}
	await assert.rejects(readProject(JSON.stringify({ ...base, data: [{ id: 9, mask: good }] })));
	assert.equal(writes, 0);
});

test('valid chunk CRCs cannot hide damaged pixel streams on open, save or copy', async () => {
	function chunk(name, data) {
		const bytes = Buffer.alloc(12 + data.length);
		bytes.writeUInt32BE(data.length);
		bytes.write(name, 4);
		data.copy(bytes, 8);
		bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
		return bytes;
	}
	function png(stream, interlace = 0) {
		// A 2 x 2 grayscale image, split inside the zlib header.
		return 'data:image/png;base64,' + Buffer.concat([
			Buffer.from('89504e470d0a1a0a', 'hex'),
			chunk('IHDR', Buffer.from([0,0,0,2, 0,0,0,2, 8,0,0,0,interlace])),
			chunk('IDAT', stream.subarray(0, 1)), chunk('IDAT', stream.subarray(1)),
			chunk('IEND', Buffer.alloc(0)),
		]).toString('base64');
	}
	const valid = deflateSync(Buffer.from([0, 255, 0, 4, 255, 255]));
	const make = image => JSON.stringify({
		...base, layers: [{ id: 1, type: 'image' }], data: [{ id: 1, data: png(valid), ...image }],
	});
	const adam7 = png(deflateSync(Buffer.from([0, 255, 0, 0, 4, 255, 255])), 1);
	assert.equal((await readProject(make({ mask: adam7 }), { forEditor: true })).data[0].mask.type, 'image/png');
	const badChecksum = Buffer.from(valid);
	badChecksum[badChecksum.length - 1] ^= 1;
	let writes = 0;
	const disk = { save() { writes++; }, create() { writes++; }, pickPlace() { writes++; } };
	for (const stream of [
		badChecksum, valid.subarray(0, -1), deflateSync(Buffer.alloc(5)), deflateSync(Buffer.alloc(7)),
		deflateSync(Buffer.from([0, 255, 0, 5, 255, 255])),
	]) {
		for (const field of ['data', 'mask']) {
			const project = make({ [field]: png(stream) });
			await assert.rejects(readProject(project, { forEditor: true }), /PNG/);
			await assert.rejects(writeProject(disk, project, { id: 'work', kind: KIND, revision: 3 }), /PNG/);
			await assert.rejects(writeProject(disk, project, null, 'copy'), /PNG/);
		}
	}
	assert.equal(writes, 0);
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

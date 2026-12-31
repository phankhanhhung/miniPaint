export const KIND = 'northstar.minipaint.project';

const pngPrefix = 'data:image/png;base64,';
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
	let value = index;
	for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
	return value;
});

function invalid() { throw new Error('Invalid PNG'); }

// Some decoders successfully return transparent pixels for a corrupt IDAT.
// Validate the zlib stream, including its checksum, and consume exactly the
// scanlines described by IHDR. Never buffer the whole inflated image.
async function checkScanlines(parts, width, height, depth, color, interlaced) {
	const channels = [1, 0, 3, 1, 2, 0, 4][color];
	if (!channels || ![1, 2, 4, 8, 16].includes(depth) || (depth < 8 && ![0, 3].includes(color)) ||
		(color === 3 && depth > 8) || interlaced > 1) invalid();
	// Adam7 passes: first x, first y, x step, y step.
	const passes = interlaced ? [
		[0,0,8,8], [4,0,8,8], [0,4,4,8], [2,0,4,4], [0,2,2,4], [1,0,2,2], [0,1,1,2],
	] : [[0,0,1,1]];
	const rows = [];
	for (const [x, y, dx, dy] of passes) {
		if (width <= x || height <= y) continue;
		const columns = Math.ceil((width - x) / dx);
		rows.push({ remaining: Math.ceil((height - y) / dy), bytes: Math.ceil(columns * channels * depth / 8) });
	}
	const reader = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
	try {
		let left = 0;
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			for (let i = 0; i < value.length;) {
				if (!left) {
					if (!rows.length || value[i++] > 4) invalid();
					left = rows[0].bytes;
					if (!--rows[0].remaining) rows.shift();
				}
				const n = Math.min(left, value.length - i);
				i += n;
				left -= n;
			}
		}
		if (left || rows.length) invalid();
	} catch {
		await reader.cancel().catch(() => {});
		invalid();
	}
}

export async function checkPNG(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) invalid();
	const parts = [];
	let ended = false;
	const width = view.getUint32(16);
	const height = view.getUint32(20);
	if (!width || !height || width > 32767 || height > 32767 || width * height > 100000000) invalid();
	for (let offset = 8; offset + 12 <= bytes.length;) {
		const size = view.getUint32(offset);
		const end = offset + 8 + size;
		if (end + 4 > bytes.length) invalid();
		const tag = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
		if (offset === 8) {
			if (tag !== 'IHDR' || size !== 13 || bytes[26] || bytes[27]) invalid();
		} else if (tag === 'IHDR') invalid();
		let crc = 0xffffffff;
		for (let i = offset + 4; i < end; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
		if ((~crc >>> 0) !== view.getUint32(end)) invalid();
		if (tag === 'IDAT') {
			if (ended) invalid();
			parts.push(bytes.subarray(offset + 8, end));
		} else if (parts.length) ended = true;
		offset = end + 4;
		if (tag === 'IEND') {
			if (size || !parts.length || offset !== bytes.length) invalid();
			return checkScanlines(parts, width, height, bytes[24], bytes[25], bytes[28]);
		}
	}
	invalid();
}

function pngBytes(src) {
	if (typeof src !== 'string' || !src.startsWith(pngPrefix + 'iVBORw0KGgo')) invalid();
	try {
		const base64 = src.slice(pngPrefix.length);
		return Uint8Array.fromBase64 ? Uint8Array.fromBase64(base64) :
			Uint8Array.from(atob(base64), c => c.charCodeAt(0));
	} catch { invalid(); }
}

export async function readProject(json, { forEditor = false } = {}) {
	const data = JSON.parse(json, (key, value) => {
		if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error('Unsafe property');
		return value;
	});
	const { width, height, version } = data?.info || {};
	if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
		width < 1 || height < 1 || width > 32767 || height > 32767 || width * height > 100000000 ||
		typeof version !== 'string' || !/^5\.\d+\.\d+$/.test(version) ||
		!Array.isArray(data.layers) || !data.layers.length || !Array.isArray(data.data)) {
		throw new Error('Invalid project');
	}
	const images = new Map();
	for (const image of data.data) {
		if (images.has(image.id)) throw new Error('Duplicate image');
		for (const field of ['data', 'mask']) {
			if (image[field] == null) continue;
			const bytes = pngBytes(image[field]);
			await checkPNG(bytes);
			if (forEditor) image[field] = new Blob([bytes], { type: 'image/png' });
		}
		images.set(image.id, image);
	}
	const ids = new Set();
	for (const layer of data.layers) {
		if (!Number.isSafeInteger(layer.id) || ids.has(layer.id)) throw new Error('Invalid layer ID');
		ids.add(layer.id);
		const render = layer.render_function;
		if (render != null && (!Array.isArray(render) || render[1] !== 'render' || typeof render[0] !== 'string')) {
			throw new Error('Invalid renderer');
		}
		if (layer.type === 'image' && !images.get(layer.id)?.data) throw new Error('Missing pixels');
		if (layer.type !== 'image' && images.get(layer.id)?.data != null) throw new Error('Unexpected pixels');
	}
	for (const id of images.keys()) if (!ids.has(id)) throw new Error('Orphaned pixels');
	return data;
}

export function imageType(name) {
	const type = /\.(png|jpg|jpeg|webp|psd|psb)$/i.exec(name)?.[1].toLowerCase();
	if (!type) return;
	if (type === 'psd' || type === 'psb') return 'image/vnd.adobe.photoshop';
	return 'image/' + (type === 'jpg' ? 'jpeg' : type);
}

export async function writeProject(disk, project, file, suggestedName) {
	await readProject(project);
	const bytes = new TextEncoder().encode(project);
	if (file) {
		if (file.kind !== KIND || file.readOnly || file.twoVersions) throw new Error('Write refused');
		return disk.save(file.id, bytes, file.revision);
	}
	const place = disk.pickPlace ? await disk.pickPlace(suggestedName) : { name: suggestedName };
	if (!place) return null;
	return disk.create(place.name, KIND, bytes, { place: place.place });
}

export const KIND = 'northstar.minipaint.project';

const pngPrefix = 'data:image/png;base64,';
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
	let value = index;
	for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
	return value;
});

// Browsers can render a truncated PNG, even with a missing IEND or a bad CRC.
// Check the container as well as checking the decoded layers in the editor.
function checkPNG(src) {
	const invalid = () => { throw new Error('Invalid embedded PNG'); };
	if (typeof src !== 'string' || !src.startsWith(pngPrefix + 'iVBORw0KGgo')) invalid();
	let bytes;
	try {
		const base64 = src.slice(pngPrefix.length);
		bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(base64) :
			Uint8Array.from(atob(base64), c => c.charCodeAt(0));
	} catch { invalid(); }
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let pixels = false;
	for (let offset = 8; offset + 12 <= bytes.length;) {
		const size = view.getUint32(offset);
		const end = offset + 8 + size;
		if (end + 4 > bytes.length) invalid();
		const tag = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
		if (offset === 8) {
			if (tag !== 'IHDR' || size !== 13) invalid();
			const width = view.getUint32(offset + 8);
			const height = view.getUint32(offset + 12);
			if (!width || !height || width > 32767 || height > 32767 || width * height > 100000000) invalid();
		} else if (tag === 'IHDR') invalid();
		let crc = 0xffffffff;
		for (let i = offset + 4; i < end; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
		if ((~crc >>> 0) !== view.getUint32(end)) invalid();
		offset = end + 4;
		if (tag === 'IDAT' && size) pixels = true;
		if (tag === 'IEND') {
			if (size || !pixels || offset !== bytes.length) invalid();
			return bytes;
		}
	}
	invalid();
}

export function readProject(json, { forEditor = false } = {}) {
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
			const bytes = checkPNG(image[field]);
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
	readProject(project);
	const bytes = new TextEncoder().encode(project);
	if (file) {
		if (file.kind !== KIND || file.readOnly || file.twoVersions) throw new Error('Write refused');
		return disk.save(file.id, bytes, file.revision);
	}
	const place = disk.pickPlace ? await disk.pickPlace(suggestedName) : { name: suggestedName };
	if (!place) return null;
	return disk.create(place.name, KIND, bytes, { place: place.place });
}

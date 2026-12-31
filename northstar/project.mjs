export const KIND = 'northstar.minipaint.project';

export function readProject(json) {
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
		for (const src of [image.data, image.mask]) {
			if (src != null && (typeof src !== 'string' || !src.startsWith('data:image/png;base64,iVBORw0KGgo'))) {
				throw new Error('Invalid embedded image');
			}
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
	}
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

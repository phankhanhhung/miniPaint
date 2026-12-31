import filter from '../.northstar/codecs/filter.worker.txt';
import inpaint from '../.northstar/codecs/inpaint.worker.txt';
import gif from '../.northstar/codecs/gif.worker.txt';

// A blob created inside the opaque frame is a valid entry point for its worker.
function workerURL(source) {
	return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
}
function start(source) {
	const url = workerURL(source);
	try { return new Worker(url); }
	finally { URL.revokeObjectURL(url); }
}

export function createFilterWorker() { return start(filter); }
export function createInpaintWorker() { return start(inpaint); }
export function renderGIF(animation) {
	// gif.js constructs the whole pool synchronously in render().
	const url = workerURL(gif);
	try {
		animation.setOption('workerScript', url);
		animation.render();
	} finally { URL.revokeObjectURL(url); }
}

export async function createPSDWorker() {
	return start((await import('../.northstar/codecs/psd.worker.txt')).default);
}
export async function createAVIFWorker() {
	return start((await import('../.northstar/codecs/avif.worker.txt')).default);
}

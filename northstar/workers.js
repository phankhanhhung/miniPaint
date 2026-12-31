// Webpack loads the source as a lazy script chunk (permitted by the frame's CSP).
// A blob created inside the opaque frame is a valid entry point for its worker.
function start(source) {
	const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
	try { return new Worker(url); }
	finally { URL.revokeObjectURL(url); }
}

export async function createPSDWorker() {
	return start((await import('../.northstar/codecs/psd.worker.txt')).default);
}
export async function createAVIFWorker() {
	return start((await import('../.northstar/codecs/avif.worker.txt')).default);
}

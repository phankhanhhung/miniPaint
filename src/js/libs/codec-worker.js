// The NorthStar build supplies worker entry points for an opaque sandbox.
export function createPSDWorker() {
	return new Worker(new URL('./psd/psd-worker.js', import.meta.url));
}

export function createAVIFWorker() {
	return new Worker(new URL('./avif/avif-worker.js', import.meta.url));
}

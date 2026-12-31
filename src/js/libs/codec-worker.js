// The NorthStar build supplies worker entry points for an opaque sandbox.
export function createFilterWorker() {
	return new Worker(new URL('./filters/filter-worker.js', import.meta.url));
}
export function createInpaintWorker() {
	return new Worker(new URL('./inpaint/inpaint-worker.js', import.meta.url));
}
export function renderGIF(animation) {
	animation.setOption('workerScript', './src/js/libs/gifjs/gif.worker.js?v=' + VERSION);
	animation.render();
}

export function createPSDWorker() {
	return new Worker(new URL('./psd/psd-worker.js', import.meta.url));
}

export function createAVIFWorker() {
	return new Worker(new URL('./avif/avif-worker.js', import.meta.url));
}

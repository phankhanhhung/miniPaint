/**
 * AVIF encoder worker. Wraps the libavif WASM build from @jsquash/avif (Apache-2.0, from Google's Squoosh).
 * The single threaded build is imported directly, so the multi threaded files (which need cross origin
 * isolation) are not bundled.
 *
 * Message in:  {id, image_data: ImageData, options: {quality, speed, ...}}
 * Message out: {id, buffer: ArrayBuffer} or {id, error: string}
 */
import avif_enc_factory from '@jsquash/avif/codec/enc/avif_enc.js';
import {defaultOptions} from '@jsquash/avif/meta.js';

var module_promise = null;

function get_module() {
	if (module_promise === null) {
		const options = { noInitialRun: true };
		// A sandboxed worker cannot fetch a data: URL under Home's network policy.
		// Feed the bundled bytes directly. The standalone build keeps its normal WASM fetch.
		const wasm = new URL('@jsquash/avif/codec/enc/avif_enc.wasm', import.meta.url);
		if (wasm.protocol === 'data:') {
			const encoded = wasm.href.slice(wasm.href.indexOf(',') + 1);
			options.wasmBinary = Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) :
				Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
		}
		module_promise = avif_enc_factory(options);
		module_promise.catch(function () {
			//allow retry on next request
			module_promise = null;
		});
	}
	return module_promise;
}

self.onmessage = async function (event) {
	var id = event.data.id;
	try {
		var image_data = event.data.image_data;
		var options = Object.assign({}, defaultOptions, event.data.options);
		delete options.lossless;
		if (event.data.options.lossless) {
			options.quality = 100;
			options.qualityAlpha = -1;
			options.subsample = 3;
		}

		var module = await get_module();
		var output = module.encode(
			new Uint8Array(image_data.data.buffer),
			image_data.width,
			image_data.height,
			options
		);
		if (!output) {
			throw new Error('Encoding error.');
		}
		//make sure we transfer a standalone buffer, never a view into WASM memory
		var buffer = (output.byteOffset === 0 && output.byteLength === output.buffer.byteLength)
			? output.buffer : output.slice().buffer;
		self.postMessage({id: id, buffer: buffer}, [buffer]);
	}
	catch (error) {
		self.postMessage({id: id, error: String(error && error.message ? error.message : error)});
	}
};

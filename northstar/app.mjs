import template from './template.js';
import { KIND, readProject, writeProject, imageType, checkPNG } from './project.js';

const engine = new URL('./engine/', import.meta.url);
const pathFor = file => '/minipaint/file-' + file.id;

function download(blob, filename) {
	if (!(blob instanceof Blob) || !blob.size || typeof filename !== 'string' ||
		!/[.](png|jpe?g|webp|gif|avif|bmp|tiff?|ps[db]|json)$/i.test(filename)) throw new Error('Invalid download');
	const link = document.createElement('a');
	link.href = URL.createObjectURL(blob.slice(0, blob.size, 'application/octet-stream'));
	link.download = filename.replace(/[\/\\\u0000-\u001f\u202a-\u202e]/g, '_');
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function connect(frame, locale, onEvent) {
	// Give this frame a dedicated channel. No broadcast document bytes, storage or Home credentials.
	const { port1, port2 } = new MessageChannel();
	let seq = 0;
	const pending = new Map();
	function wait(id) {
		return new Promise((resolve, reject) => {
			const timeout = setTimeout(() => {
				pending.delete(id);
				reject(new Error('Editor timed out'));
			}, 45000);
			pending.set(id, { resolve, reject, timeout });
		});
	}
	const ready = wait(0);
	// An opaque iframe sees its own layout viewport even when the phone
	// keyboard covers it. Send only the visible vertical bounds in frame CSS px.
	const viewport = window.visualViewport;
	let pendingView = 0;
	function updateView() {
		if (pendingView) return;
		pendingView = requestAnimationFrame(() => {
			pendingView = 0;
			const bounds = frame.getBoundingClientRect();
			const top = (viewport?.offsetTop ?? 0) - bounds.top;
			port1.postMessage({ op: 'viewport', payload: {
				top: Math.max(0, top),
				bottom: Math.min(bounds.height, top + (viewport?.height ?? window.innerHeight)),
			} });
		});
	}
	const observer = new ResizeObserver(updateView);
	port1.onmessage = ({ data }) => {
		if (data.event === 'ready' && data.touch) {
			observer.observe(frame);
			viewport?.addEventListener('resize', updateView);
			viewport?.addEventListener('scroll', updateView);
			window.addEventListener('scroll', updateView);
			updateView();
		}
		const id = data.event === 'ready' ? 0 : data.id;
		if (id === undefined) return onEvent(data);
		const call = pending.get(id);
		if (!call) return;
		clearTimeout(call.timeout);
		pending.delete(id);
		if (data.error) call.reject(new Error(data.error));
		else call.resolve(data.result);
	};
	frame.addEventListener('load', () => {
		frame.contentWindow.postMessage('minipaint-connect', '*', [port2]);
	}, { once: true });
	frame.title = 'miniPaint';
	frame.inert = true;
	frame.sandbox = 'allow-scripts allow-downloads allow-modals';
	frame.srcdoc = `<!doctype html><html lang="${locale}"><head>
	<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';
		script-src ${engine.href} 'wasm-unsafe-eval'; style-src 'unsafe-inline';
		img-src ${engine.href} data: blob:; font-src data: blob:; worker-src blob: ${engine.href};
		connect-src ${engine.href} data: blob:; base-uri ${engine.href}">
	<base href="${engine.href}"><script src="dist/bundle.js"></script></head>
	<body class="theme-dark">${template}</body></html>`;
	return {
		ready,
		request(op, payload) {
			const id = ++seq;
			const promise = wait(id);
			port1.postMessage({ id, op, payload });
			return promise;
		},
		close() {
			observer.disconnect();
			viewport?.removeEventListener('resize', updateView);
			viewport?.removeEventListener('scroll', updateView);
			window.removeEventListener('scroll', updateView);
			cancelAnimationFrame(pendingView);
			port1.close();
			for (const call of pending.values()) {
				clearTimeout(call.timeout);
				call.reject(new Error('Closed'));
			}
			pending.clear();
			frame.remove();
		},
	};
}

export default {
	async mount(host, target, route) {
		const { disk, signal, navigation } = host;
		let vi = host.locale.startsWith('vi');
		const t = (a, b) => vi ? a : b;
		const full = () => host.entitlements.access() === 'full';
		const root = target.attachShadow({ mode: 'open' });
		root.innerHTML = `<style>
			:host{display:flex;flex:1;min-width:0;min-height:0;flex-direction:column;background:#24262b;color:#f5f6f8;font:13px system-ui,sans-serif}
			header{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:7px 12px;background:#202226;border-bottom:1px solid #40434a}
			strong{max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
			button,select{font:inherit;font-weight:500;color:inherit;background:#353941;border:1px solid #494e58;padding:6px 10px;border-radius:6px;cursor:pointer;max-width:220px}
			button:hover:enabled,select:hover{background:#494f5b}
			button:disabled{cursor:default;opacity:.48}
			[data-action=save]{background:#1160cd;border-color:#337cda;color:white}
			[data-action=save]:hover:enabled{background:#2975dc}
			button:focus-visible,select:focus-visible{outline:2px solid #8ac2ff;outline-offset:1px}
			.status{flex:1;min-width:110px;color:#b6c3d2;font-size:12px;padding:0 6px;overflow-wrap:anywhere}
			.status span{display:block}
			output[data-state=error],output[data-state=conflict],[data-png=error],[data-png=waiting]{color:#ffb48c}
			iframe{display:block;flex:1;width:100%;min-height:0;border:0}
			@media(max-width:650px){header{gap:4px;padding:5px}button,select{font-size:12px;padding:5px 7px}strong{max-width:120px}}
		</style><header>
			<strong></strong><div class="status"><output aria-live="polite"></output><span role="status"></span></div>
			<button data-action="new"></button>
			<button data-action="open"></button>
			<button data-action="import"></button>
			<select hidden></select>
			<button data-action="save" title="Ctrl+S"></button>
			<button data-action="copy"></button>
			<button data-action="png"></button>
			<button data-action="attach"></button>
		</header>`;
		const name = root.querySelector('strong');
		const output = root.querySelector('output');
		const receipt = root.querySelector('.status span');
		const drafts = root.querySelector('select');
		const button = key => root.querySelector('[data-action="' + key + '"]');
		button('import').hidden = !disk.pickAttachment;
		button('attach').hidden = !disk.saveAttachment;
		button('open').hidden = !disk.pickFile;
		function labels() {
			button('new').textContent = t('Tạo mới', 'New');
			button('open').textContent = t('Mở dự án', 'Open project');
			button('import').textContent = t('Nhập ảnh', 'Import image');
			button('save').textContent = t('Lưu', 'Save');
			button('copy').textContent = t('Lưu bản sao', 'Save a copy');
			button('png').textContent = t('Xuất PNG', 'Export PNG');
			button('attach').textContent = t('Lưu PNG vào Drive', 'Save PNG to Drive');
			drafts.setAttribute('aria-label', t('Bản nháp', 'Drafts'));
		}
		labels();
		const untitled = () => t('Ảnh chưa đặt tên', 'Untitled image');
		let current;
		const active = s => current === s && !signal.aborted;
		function show(s, state, message) {
			if (!active(s)) return;
			const file = s.detached ? null : s.file;
			const readOnly = !full() || s.file?.readOnly;
			name.textContent = file?.name || s.name || untitled();
			name.title = name.textContent;
			for (const op of ['new', 'open', 'import']) button(op).disabled = !!s.busy || (op !== 'open' && !full());
			drafts.disabled = !!s.busy || !full();
			for (const op of ['save', 'copy', 'png', 'attach']) {
				button(op).disabled = !s.ready || !!s.busy || (op !== 'png' && !full()) ||
					(op === 'save' && !!(readOnly || file?.twoVersions || s.stale));
			}
			if (s.frame) s.frame.inert = !!(!s.ready || s.busy || readOnly);
			if (!state) {
				if (!s.ready) return;
				if (s.stale || file?.twoVersions) return show(s, 'conflict', t('Tệp đã thay đổi. Hãy lưu bản sao.', 'File changed. Save a copy.'));
				if (readOnly) return show(s, 'readonly', t('Chỉ xem', 'Read only'));
				if (s.dirty) return show(s, 'dirty', t('Chưa lưu', 'Unsaved'));
				if (!file) return show(s, 'new', t('Dự án mới', 'New project'));
				if (file.notTaken || file.waitingSince != null) return show(s, 'waiting', t('Đang chờ đồng bộ Drive', 'Waiting for Drive'));
				return show(s, 'saved', file.store === 'company' ? t('Đã lưu trên Drive','Saved to Drive') : t('Đã lưu trên thiết bị','Saved on device'));
			}
			output.dataset.state = state;
			output.textContent = message;
		}

		async function listDrafts(s) {
			if (!disk.held || !full()) return;
			const rows = await disk.held.rows(KIND);
			if (!active(s)) return;
			drafts.replaceChildren(new Option(t('Bản nháp', 'Drafts'), ''));
			for (const { key, value } of rows) {
				if (key[1] !== s.key[1]) drafts.add(new Option(value.name + ' · ' + new Date(value.time).toLocaleString(host.locale), key[1]));
			}
			drafts.hidden = drafts.options.length === 1;
		}
		function keep(s, json) {
			if (!disk.held) return;
			const row = { key: s.key };
			if (json) row.value = { name: s.file?.name || s.name || untitled(), json, time: Date.now() };
			return disk.held.put([row]);
		}
		async function refreshDirty(s) {
			// A final input message can still be travelling across the frame boundary.
			if (s.ready && !s.busy && !s.dirty && !s.file?.readOnly && full()) {
				const status = await s.editor.request('status');
				if (status.dirty) Object.assign(s, status);
			}
		}
		// An explicit snapshot supersedes a background PNG encode. A storage
		// write already in progress still has to finish before the newer one.
		function supersedeDraft(s) {
			const job = s.capturing;
			if (!job) return;
			if (!job.background || job.writing) return job.done;
			s.capturing = null;
		}
		async function capture(s, leaving = false) {
			if (s.checkpoint) return (await s.checkpoint).draftReady;
			if (!s.ready || !s.dirty) return true;
			if (!disk.held || s.busy) return false;
			if (leaving) await supersedeDraft(s);
			if (s.capturing) return s.capturing.done;
			const job = s.capturing = { background: !leaving, writing: false };
			job.done = (async () => {
				try {
					const { json } = await s.editor.request(leaving ? 'snapshot' : 'draft');
					if (job !== s.capturing) return false;
					job.writing = true;
					if (s.dirty) await keep(s, json);
					return true;
				} catch {
					if (job === s.capturing) show(s, 'error', t('Chưa giữ được bản nháp. Hãy lưu dự án.', 'Draft unavailable. Save the project.'));
					return false;
				} finally {
					if (s.capturing === job) s.capturing = null;
				}
			})();
			return job.done;
		}
		// Register the promise before yielding so unmount can finish the local
		// write without waiting for the user to dismiss a Drive picker.
		function checkpoint(s, exporting = false) {
			clearTimeout(s.timer);
			s.checkpoint = (async () => {
				const snapshot = await s.editor.request(exporting ? 'checkpoint' : 'snapshot');
				await supersedeDraft(s);
				let draftReady = true;
				if (snapshot.dirty && !s.file?.readOnly && disk.held) {
					try { await keep(s, snapshot.json); }
					catch { draftReady = false; }
				}
				return { ...snapshot, draftReady };
			})();
			return s.checkpoint;
		}
		function schedule(s) {
			clearTimeout(s.timer);
			// Edits made during PNG encoding need their own snapshot. A pending
			// capture started before those edits and cannot include them.
			if (s.dirty) s.timer = setTimeout(() => {
				if (s.capturing) schedule(s);
				else capture(s);
			}, 900);
			else keep(s)?.catch(() => {});
		}

		function fileChanged(s, { id, file }) {
			if (s.file?.id !== id) return;
			if (file && file.revision === s.file.revision) s.file = file;
			else s.stale = true;
		}
		function finish(s) {
			s.checkpoint = null;
			s.busy = false;
			// Compare against the result of our own write, or the old file on cancellation.
			if (s.pendingChange) fileChanged(s, s.pendingChange);
			s.pendingChange = null;
			if (s.dirty) schedule(s);
		}

		async function save(s, copy = false) {
			if (!active(s) || !s.ready || s.busy || button(copy ? 'copy' : 'save').disabled) return;
			s.busy = true;
			clearTimeout(s.timer);
			show(s, 'saving', t('Đang lưu…', 'Saving…'));
			try {
				const { json, detached } = await checkpoint(s);
				if (!active(s) || !full()) return;
				const original = detached || copy ? null : s.file;
				const proposed = copy ? name.textContent + t(' (bản sao)', ' (copy)') : name.textContent;
				const file = await writeProject(disk, json, original, proposed);
				if (!file || !active(s)) return;
				s.file = file;
				s.stale = false;
				Object.assign(s, await s.editor.request('saved'));
				if (!s.dirty) await keep(s)?.catch(() => {
					s.error = t('Đã lưu, chưa xóa được bản nháp.', 'Saved, but the local draft remains.');
				});
				s.path = pathFor(file);
				if (!original && active(s)) navigation.go(s.path, { replace: true });
			} catch {
				s.error = t('Chưa lưu được. Hãy thử lưu bản sao.', 'Save failed. Try saving a copy.');
			} finally {
				finish(s);
				show(s, s.error ? 'error' : null, s.error);
				s.error = null;
			}
		}
		function pngStatus(s, state) {
			if (!active(s)) return;
			s.png = state;
			receipt.dataset.png = state;
			receipt.textContent = ({
				saving: t('Đang xuất PNG…', 'Exporting PNG…'),
				cancelled: t('Đã hủy lưu PNG.', 'PNG save cancelled.'),
				waiting: t('PNG đã xếp hàng đồng bộ. Kiểm tra trong Drive.', 'PNG queued for sync. Check Drive.'),
				saved: t('Đã lưu PNG trên Drive.', 'PNG saved to Drive.'),
				local: t('Đã lưu PNG trên thiết bị.', 'PNG saved on device.'),
				error: t('Chưa xác nhận được PNG. Hãy kiểm tra Drive.', 'PNG unconfirmed. Check Drive.'),
			})[state] || '';
		}
		async function exportImage(s, toDisk) {
			if (s.busy || !s.ready) return;
			s.busy = true;
			if (toDisk) {
				s.exportId = (s.exportId || 0) + 1;
				pngStatus(s, 'saving');
				show(s);
			} else show(s, 'exporting', t('Đang xuất PNG…', 'Exporting PNG…'));
			let error;
			try {
				const { draftReady } = await checkpoint(s, true);
				if (!draftReady && toDisk) {
					pngStatus(s, 'cancelled');
					error = t('Chưa giữ được bản nháp. Hãy lưu dự án.', 'Draft unavailable. Save the project.');
					return;
				}
				if (!active(s)) return;
				const blob = await s.editor.request('png');
				if (!active(s)) return;
				const filename = name.textContent.replace(/\.minipaint$/i, '') + '.png';
				if (toDisk) {
					const exportId = s.exportId;
					const file = await disk.saveAttachment(filename, new Uint8Array(await blob.arrayBuffer()), synced => {
						if (s.exportId === exportId) pngStatus(s, synced ? 'saved' : 'error');
					});
					if (s.png === 'saving') pngStatus(s, !file ? 'cancelled' :
						file.notTaken || file.twoVersions ? 'error' : file.waitingSince != null ? 'waiting' :
							file.store === 'company' ? 'saved' : 'local');
				} else {
					download(blob, filename);
				}
			} catch {
				if (toDisk) pngStatus(s, 'error');
				else error = t('Không xuất được PNG.', 'Could not export PNG.');
			}
			finally {
				finish(s);
				show(s, error ? 'error' : null, error);
			}
		}
		async function start(path, source = {}) {
			const before = current;
			if (before) {
				if (before.busy) return;
				before.busy = true;
				clearTimeout(before.timer);
				await before.capturing?.done;
				before.editor?.close();
			}
			const s = current = {
				path, name: source.name, dirty: !!(source.image || source.draft),
				key: [KIND, source.draft || crypto.randomUUID()],
			};
			pngStatus(s, '');
			show(s, 'loading', t('Đang mở…', 'Opening…'));
			listDrafts(s).catch(() => {});
			try {
				let project;
				if (source.draft) {
					const [row] = await disk.held.rows(...s.key);
					project = await readProject(row.value.json, { forEditor: true });
					s.name = row.value.name;
				} else if (path.startsWith('/minipaint/file-')) {
					const { file, bytes } = await disk.open(path.slice('/minipaint/file-'.length));
					if (file.kind !== KIND) throw new Error('Wrong file kind');
					project = await readProject(new TextDecoder('utf-8', { fatal: true }).decode(bytes), { forEditor: true });
					s.file = file;
				}
				if (!active(s)) return;
				s.frame = document.createElement('iframe');
				s.editor = connect(s.frame, vi ? 'vi' : 'en', data => {
					if (!active(s) || !s.ready) return;
					if (data.event === 'save') void save(s);
					if (data.event === 'download') {
						try { download(data.blob, data.filename); }
						catch { show(s, 'error', t('Không tải được tệp.', 'Download failed.')); }
					}
					if (data.event === 'change' && !s.file?.readOnly && full()) {
						s.dirty = data.dirty;
						s.detached = data.detached;
						schedule(s);
						show(s);
					}
				});
				root.append(s.frame);
				await s.editor.ready;
				await s.editor.request('start', { project, image: source.image, unsaved: s.dirty });
				if (s.pendingLocale) await s.editor.request('locale', s.pendingLocale);
				s.ready = true;
				show(s);
				if (s.dirty) schedule(s);
			} catch {
				s.editor?.close();
				show(s, 'error', t('Không mở được dự án hoặc ảnh. Tệp gốc vẫn được giữ.', 'Cannot open this project or image. Original preserved.'));
			}
		}
		async function switchTo(path, source) {
			const s = current;
			if (s.busy) return;
			await refreshDirty(s);
			if (!active(s) || s.busy) return;
			if (s.dirty) {
				if (!window.confirm(t('Rời dự án chưa lưu và giữ bản nháp trên thiết bị?', 'Leave this unsaved project and keep a draft on this device?'))) return;
				if (!await capture(s, true)) return;
			}
			if (!active(s)) return;
			await start(path, source);
			if (s.path !== path) navigation.go(path);
		}
		function action(op, fn) {
			button(op).onclick = () => fn(current).catch(() => show(current, 'error', t('Không thể hoàn tất thao tác.', 'Could not complete this operation.')));
		}
		action('new', () => switchTo('/minipaint/new'));
		action('open', async () => {
			const file = await disk.pickFile();
			if (file) await switchTo(pathFor(file));
		});
		action('import', async s => {
			const image = await disk.pickAttachment();
			if (!image) return;
			const mime = imageType(image.name);
			if (!mime) return show(s, 'error', t('Hãy chọn ảnh PNG, JPEG, WebP hoặc PSD.', 'Choose PNG, JPEG, WebP or PSD.'));
			if (mime === 'image/png') {
				try { await checkPNG(new Uint8Array(image.bytes)); }
				catch { return show(s, 'error', t('Ảnh PNG bị hỏng. Dự án hiện tại vẫn được giữ.', 'Invalid PNG. Current project preserved.')); }
			}
			await switchTo('/minipaint/new', { image: { ...image, mime }, name: image.name.replace(/\.[^.]+$/, '') });
		});
		drafts.onchange = () => {
			const draft = drafts.value;
			drafts.value = '';
			if (draft) void switchTo('/minipaint/new', { draft });
		};
		action('save', s => save(s));
		action('copy', s => save(s, true));
		action('png', s => exportImage(s, false));
		action('attach', s => exportImage(s, true));
		window.addEventListener('keydown', event => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
				event.preventDefault();
				if (!event.repeat) void save(current, event.shiftKey);
			}
		}, { signal });
		window.addEventListener('beforeunload', event => {
			if (current?.dirty || current?.busy) {
				event.preventDefault();
				event.returnValue = true;
			}
		}, { signal });
		const stop = disk.watch(change => {
			const s = current;
			if (s?.file?.id !== change.id) return;
			if (s.busy) {
				s.pendingChange = change;
				return;
			}
			fileChanged(s, change);
			show(s);
		});
		void start(route.path);
		return {
			setLocale(locale) {
				vi = locale.startsWith('vi');
				const s = current;
				labels();
				pngStatus(s, s.png);
				listDrafts(s).catch(() => {});
				s.pendingLocale = vi ? 'vi' : 'en';
				if (s.ready) {
					s.editor.request('locale', s.pendingLocale).catch(() => {});
					if (!s.busy && output.dataset.state !== 'error') show(s);
				}
			},
			async navigate({ path }) {
				const s = current;
				if (s.path === path) return;
				if (s.busy) return navigation.go(s.path, { replace: true });
				await refreshDirty(s);
				if (!await capture(s, true)) return navigation.go(s.path, { replace: true });
				if (active(s)) await start(path);
			},
			async unmount() {
				stop();
				const s = current;
				clearTimeout(s.timer);
				try {
					await refreshDirty(s);
					await capture(s, true);
				} finally {
					s.editor?.close();
					root.replaceChildren();
				}
			},
		};
	},
};

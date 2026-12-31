// Runs in a sandboxed frame. It has no access to Home, Drive or the user's browser storage.
import app from '../src/js/app.js';
import config from '../src/js/config.js';
import menu from '../src/js/config-menu.js';
import shortcuts from '../src/js/config-shortcuts.js';
import Helper from '../src/js/libs/helpers.js';

// Browser-global quick saves, remote image search and remote model downloads don't belong here.
const hidden = new Set([
	'file/quicksave.quicksave', 'file/quickload.quickload', 'file/recover.recover',
	'file/open.open_url', 'file/open.search', 'file/open.open_sample',
	'image/remove_background.select_subject', 'image/remove_background.remove_background',
	'image/upscale.upscale',
]);
function prune(items) {
	for (let i = items.length - 1; i >= 0; i--) {
		const item = items[i];
		if (item.children) prune(item.children);
		if (hidden.has(item.target) || (item.divider && (!items[i + 1] || items[i + 1].divider))) {
			items.splice(i, 1);
		}
	}
}
prune(menu);
config.TOOLS.find(tool => tool.name === 'remove').attributes.method = { value: 'Classic', values: ['Classic'] };
for (const target of hidden) delete shortcuts[target];
const preferences = new Map([['lang', document.documentElement.lang], ['exit_confirm', false]]);
Helper.prototype.getCookie = name => preferences.get(name) ?? null;
Helper.prototype.setCookie = (name, value) => preferences.set(name, value);

// Use the editor's stored-document path. It copies the bitmaps before returning.
// A bad pixel stream must abort opening before the first layer is installed.
async function openProject(project, file) {
	const bitmaps = [];
	try {
		for (const image of project.data) {
			for (const field of ['data', 'mask']) {
				if (!image[field]) continue;
				const bitmap = await createImageBitmap(image[field]);
				bitmaps.push(bitmap);
				image[field] = bitmap;
			}
		}
		if (!await app.FileOpen.load_json(project, file)) throw new Error('Could not open the project');
		const layers = new Map(config.layers.map(layer => [layer.id, layer]));
		for (const image of project.data) {
			const layer = layers.get(image.id);
			if (image.mask && !layer?.mask) throw new Error('Lost layer mask');
			if (image.data && !layer?.link) throw new Error('Lost layer pixels');
		}
	} finally {
		for (const bitmap of bitmaps) bitmap.close();
	}
}

function connect(event) {
	if (event.source !== window.parent || event.data !== 'minipaint-connect' || !event.ports[0]) return;
	window.removeEventListener('message', connect);
	const port = event.ports[0];
	const send = message => port.postMessage(message);
	let ready = false;
	let previous, saved, savedFile, snapshot;
	const current = () => app.DocumentFile.get_last_change();
	const liveText = () => {
		const tool = app.GUI.GUI_tools.tools_modules.text.object;
		return !!tool.focused_layer && JSON.stringify(tool.focused_layer.data) !== tool.focusedValue;
	};
	const status = () => ({
		dirty: saved !== current() || liveText(),
		detached: savedFile !== app.DocumentFile.file,
	});
	function changed(typing = false) {
		if (!ready || (!typing && previous === current())) return;
		previous = current();
		send({ event: 'change', ...status() });
	}
	// Upstream disables its browser autosave when embedded. Keep history notifications for Home.
	app.Autosave.schedule = () => changed();
	app.Autosave.on_text_change = layer => {
		if (ready && app.GUI.GUI_tools.tools_modules.text.object.focused_layer === layer) changed(true);
	};
	app.DocumentFile.save = () => {
		if (!document.querySelector('#popups .popup')) send({ event: 'save' });
	};
	port.onmessage = async ({ data: { id, op, payload } }) => {
		try {
			let result;
			if (op === 'start') {
				const file = app.DocumentFile.create_file('project.json');
				if (payload.project) await openProject(payload.project, file);
				if (payload.image) {
					const { name, bytes, mime } = payload.image;
					await app.Embed.open(new Blob([bytes], { type: mime }), { name });
				}
				app.DocumentFile.set_file(file);
				previous = current();
				saved = payload.unsaved ? undefined : previous;
				savedFile = file;
				if (!payload.unsaved) app.DocumentFile.mark_saved(file);
				ready = true;
			} else if (op === 'locale') {
				app.GUI.Tools_translate.translate(payload);
			} else if (op === 'status') {
				result = status();
			} else if (op === 'draft') {
				// Background drafts must never commit live text or an unfinished transform.
				if (app.State.queue) await app.State.queue;
				if (app.State.running_actions) throw new Error('Editor busy');
				result = { json: app.FileSave.export_as_json() };
			} else if (op === 'snapshot' || op === 'png') {
				await app.GUI.finish_tool_changes();
				if (app.State.queue) await app.State.queue;
				if (app.State.running_actions) throw new Error('Editor busy');
				if (op === 'png') {
					result = await app.Embed.export({ type: 'PNG' });
				} else {
					snapshot = { action: current(), file: app.DocumentFile.file };
					result = { json: app.FileSave.export_as_json(), detached: savedFile !== snapshot.file };
				}
			} else if (op === 'saved') {
				saved = snapshot.action;
				savedFile = snapshot.file;
				if (!savedFile && !app.DocumentFile.file && current() === saved) {
					savedFile = app.DocumentFile.create_file('project.json');
					app.DocumentFile.set_file(savedFile);
				}
				app.DocumentFile.mark_saved(savedFile, saved);
				result = status();
			}
			send({ id, result });
		} catch (error) {
			send({ id, error: String(error.message || error) });
		}
	};
	send({ event: 'ready' });
}
window.addEventListener('message', connect);

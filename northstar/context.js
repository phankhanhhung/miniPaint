import app from '../src/js/app.js';
import config from '../src/js/config.js';
import { contextActions, sampling, t } from './context-actions.js';

const toolGroups = [
	['select', 'transform', 'crop'], ['selection', 'lasso', 'magic_wand'],
	['brush', 'pencil', 'erase', 'magic_erase'], ['fill', 'gradient', 'pick_color'],
	['heal', 'remove', 'clone'], ['blur', 'sharpen', 'smudge'], ['dodge_burn', 'desaturate'],
	['pen', 'shape', 'text'],
];
const row = '#layers .item[data-id]';
const tools = '#tools_container .item';
const rulers = '#ruler_top, #ruler_left';
const editable = 'input,textarea,select,[contenteditable=true]';
const busy = () => app.State.running_actions || app.State.queue || document.querySelector('#popups .popup');
const tr = value => app.GUI.Tools_translate.get_text(value);
const el = (tag, text) => {
	const node = document.createElement(tag);
	if (text != null) node.textContent = text;
	return node;
};

function controls(panel, execute) {
	function item(id, label, action, disabled = false, key = '', checked) {
		const button = el('button');
		button.type = 'button';
		button.dataset.command = id;
		button.disabled = disabled;
		button.setAttribute('role', checked == null ? 'menuitem' : 'menuitemcheckbox');
		if (checked != null) button.setAttribute('aria-checked', String(checked));
		button.append(el('span', label));
		if (key) button.append(el('kbd', key));
		button.addEventListener('click', () => execute(action));
		panel.append(button);
	}
	function cmd(id, vi, en, disabled) {
		item(id, t(vi, en), () => app.Shortcuts.run(id), disabled, app.Shortcuts.get_label(id));
	}
	function field(key, label, control) {
		const group = el('label');
		control.dataset.field = key;
		group.append(el('span', label), control);
		panel.append(group);
	}
	function number(key, label, value, min, max, change) {
		const input = el('input');
		Object.assign(input, { type: 'number', value, min, max, step: 1 });
		input.addEventListener('change', () => {
			value = Number.isFinite(input.valueAsNumber) ? Math.min(max, Math.max(min, Math.round(input.valueAsNumber))) : value;
			input.value = value;
			change(value);
			const preset = panel.querySelector('[data-field="preset"]');
			if (preset) preset.value = config.TOOL.attributes.preset.value;
		});
		field(key, label, input);
	}
	function options(key, label, values, value, change, refresh) {
		const select = el('select');
		for (const name of values) {
			if (refresh && name.startsWith('[')) continue;
			select.add(new Option(refresh ? tr(name) : name, name));
		}
		select.value = value;
		select.addEventListener('change', () => {
			change(select.value);
			if (refresh) {
				for (const input of panel.querySelectorAll('input[data-field]')) {
					const attr = config.TOOL.attributes[input.dataset.field];
					input.value = attr.value ?? attr;
				}
			}
		});
		field(key, label, select);
	}
	return { item, cmd, number, options, line: () => panel.append(el('hr')) };
}

export function installContext(ready) {
	const actions = contextActions();
	app.GUI.modules['edit/colors'] = { swap: actions.swap };
	let panel, previous, hold, pressed, lastDigit;
	const more = el('button', '•••');
	more.type = 'button';
	more.id = 'ns-layer-menu';
	more.setAttribute('aria-haspopup', 'menu');
	function translate() {
		const text = t('Lệnh cho lớp', 'Layer commands');
		more.title = text + ' (Shift+F10)';
		more.setAttribute('aria-label', text);
	}
	translate();
	document.querySelector('.layers_toolbar').append(more);
	more.addEventListener('click', () => {
		const rect = more.getBoundingClientRect();
		show(more, rect.left, rect.bottom, true);
	});
	function close(restore = false) {
		if (!panel) return false;
		panel.remove();
		more.setAttribute('aria-expanded', 'false');
		panel = null;
		if (restore && previous?.isConnected) previous.focus({ preventScroll: true });
		previous = null;
		return true;
	}
	const allowed = () => ready() && config.layer && !busy();
	const canvasEnabled = () => allowed() && !sampling() && !config.mouse_lock;
	function show(target, x, y, keyboard = false) {
		if (!allowed()) return false;
		const entry = target === more ? document.querySelector('#layers .item[data-id="' + config.layer.id + '"]') : target.closest(row);
		const tool = target.closest(tools);
		const ruler = target.closest(rulers);
		const canvas = target.closest('#main_wrapper');
		if (!entry && !tool && !ruler && !(canvas && canvasEnabled())) return false;
		const active = config.layer;
		const selected = app.Layers.get_selected_top_layers();
		const clicked = entry ? app.Layers.get_layer(Number(entry.dataset.id)) : active;
		if (!clicked) return false;
		const changeLayer = entry && clicked !== active && !selected.includes(clicked);
		close();
		app.GUI.GUI_menu.close_menu();
		app.GUI.GUI_colors.close_swatch_menu();
		previous = document.activeElement;
		const menu = panel = el('div');
		menu.id = 'ns-context';
		menu.setAttribute('role', 'menu');
		menu.tabIndex = -1;
		const title = entry ? (selected.length > 1 && selected.includes(clicked)
			? selected.length + t(' lớp đã chọn', ' layers selected') : clicked.name)
			: ruler ? t('Thước và đường dóng', 'Rulers and guides') : tool ? t('Công cụ', 'Tools')
			: app.Selection.has_selection() ? t('Vùng chọn', 'Selection')
			: tr(app.Shortcuts.get_tool_title(config.TOOL));
		menu.setAttribute('aria-label', title);
		const heading = el('strong', title);
		heading.title = title;
		if (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0) {
			// The menu can fill the iframe, leaving no usable outside tap target.
			const header = el('div');
			header.className = 'ns-context-header';
			const dismiss = el('button', '×');
			dismiss.type = 'button';
			dismiss.setAttribute('role', 'menuitem');
			dismiss.setAttribute('aria-label', t('Đóng menu', 'Close menu'));
			dismiss.addEventListener('click', () => close());
			header.append(heading, dismiss);
			menu.append(header);
		} else menu.append(heading);
		const ui = controls(menu, async action => {
			if (menu !== panel) return;
			close();
			// Opening or cancelling must never reset the pixel selection, dirty the
			// project, or silently operate on a different layer after an undo.
			if (!allowed() || config.layer !== active || !config.layers.includes(clicked)) return;
			if (changeLayer) {
				await app.GUI.finish_tool_changes();
				if (!allowed() || config.layer !== active || !config.layers.includes(clicked)) return;
				const result = await app.State.do_action(new app.Actions.Select_layer_action(clicked.id));
				if (result.status !== 'completed' || config.layer !== clicked) return;
			}
			await action();
		});
		if (entry) {
			more.setAttribute('aria-expanded', 'true');
			actions.layers(ui, clicked, true);
		} else if (ruler) actions.guides(ui);
		else if (tool) {
			for (const name of toolGroups.find(names => names.includes(tool.id)) || [tool.id]) {
				const id = name === 'transform' ? 'image/transform.transform' : 'tool/' + name;
				const command = app.Shortcuts.commands.get(id);
				if (!command) continue;
				ui.item(id, tr(command.path.at(-1)), () => {
					app.GUI.GUI_panels.close_drawers();
					app.Shortcuts.run(id);
				}, false, app.Shortcuts.get_label(id), config.TOOL.name === name);
			}
			ui.line();
			ui.cmd('help/shortcuts.shortcuts', 'Phím tắt…', 'Keyboard shortcuts…');
		} else {
			const selection = app.Selection.has_selection();
			if (selection) actions.selection(ui, active);
			const properties = !selection && actions.properties(ui);
			const pos = app.Tools.get_mouse_coordinates_from_event({ pageX: x + scrollX, pageY: y + scrollY });
			const hit = app.GUI.GUI_tools.tools_modules.select.object.find_layer_at(pos.x, pos.y);
			if (hit && hit !== active) {
				ui.item('pick', t('Chọn lớp · ', 'Select layer · ') + hit.name, () =>
					app.State.do_action(new app.Actions.Select_layer_action(hit.id)));
				ui.line();
			}
			ui.item('layers', t('Lệnh cho lớp · ', 'Layer commands · ') + active.name + '  ›', () => {
				const activeRow = document.querySelector('#layers .item[data-id="' + active.id + '"]');
				if (activeRow) show(activeRow, x, y, true);
			});
			if (!selection) actions.layers(ui, active, false);
			ui.line();
			actions.clipboard(ui, active);
			if (!selection && !properties) {
				ui.line();
				ui.cmd('view/zoom.auto', 'Vừa cửa sổ', 'Fit window');
				ui.cmd('view/zoom.original', 'Kích thước thật', 'Actual size');
				ui.cmd('view/ruler.ruler', config.ruler_active ? 'Ẩn thước' : 'Hiện thước', config.ruler_active ? 'Hide rulers' : 'Show rulers');
			}
		}
		document.body.append(menu);
		menu.style.left = Math.max(5, Math.min(x, innerWidth - menu.offsetWidth - 5)) + 'px';
		menu.style.top = Math.max(5, Math.min(y, innerHeight - menu.offsetHeight - 5)) + 'px';
		// A secondary press may be the first interaction inside Home's iframe.
		// Claim keyboard focus without committing a live text selection.
		if (keyboard) menu.querySelector('button[data-command]:enabled')?.focus({ preventScroll: true });
		else if (!document.hasFocus() || !previous?.matches(editable)) menu.focus({ preventScroll: true });
		return true;
	}

	function keydown(e) {
		if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || !ready()) return;
		const target = e.target;
		if (panel) {
			const input = target.closest(editable);
			const buttons = [...panel.querySelectorAll('button:enabled,input,select')];
			const index = buttons.indexOf(document.activeElement);
			let next;
			if (e.key === 'Escape') close(true);
			else if (e.key === 'Tab') next = e.shiftKey ? (index < 0 ? -1 : index - 1) : index + 1;
			else if (!input && e.key === 'ArrowDown') next = index + 1;
			else if (!input && e.key === 'ArrowUp') next = index < 0 ? -1 : index - 1;
			else if (!input && e.key === 'Home') next = 0;
			else if (!input && e.key === 'End') next = -1;
			else if (e.key === 'Enter' && input?.type === 'number') { input.blur(); panel?.focus(); }
			else if (input || (index >= 0 && ['Enter', ' '].includes(e.key))) {
				e.stopPropagation();
				return;
			} else { close(); return; }
			if (next != null) buttons[(next + buttons.length) % buttons.length]?.focus();
			e.preventDefault();
			e.stopImmediatePropagation();
			return;
		}
		if (target.closest(editable) || target.isContentEditable || !allowed() || app.Shortcuts.pointer_pressed ||
			e.getModifierState('AltGraph')) return;
		const key = app.Shortcuts.get_event_key(e);
		if (key === 'ContextMenu' || key === 'Shift+F10') {
			const anchor = target.closest(row + ',' + tools + ',' + rulers + ',#ns-layer-menu') || document.querySelector('#canvas_minipaint');
			const rect = anchor.getBoundingClientRect();
			if (!show(anchor, rect.left + rect.width / 2, rect.top + rect.height / 2, true)) return;
		} else if (app.Shortcuts.get_event_command(e)) {
			if (app.Shortcuts.get_event_command(e) === 'tool/default_color') actions.reset();
			return;
		} else if (/^[0-9]$/.test(key) && app.GUI.GUI_tools.get_brush_attributes()?.opacity) {
			if (!e.repeat) {
				const pair = lastDigit && lastDigit.tool === config.TOOL && e.timeStamp - lastDigit.time < 600;
				const value = pair ? Number(lastDigit.key + key) : Number(key) * 10;
				app.GUI.GUI_tools.set_attribute('opacity', value || 100);
				lastDigit = pair ? null : { key, tool: config.TOOL, time: e.timeStamp };
			}
		} else return;
		e.preventDefault();
		e.stopImmediatePropagation();
	}

	function cancelHold() { clearTimeout(hold); hold = pressed = null; }
	app.canvasContext = { enabled: canvasEnabled, open: (x, y) => show(document.querySelector('#main_wrapper'), x, y), close };
	window.addEventListener('keydown', keydown, true);
	window.addEventListener('contextmenu', event => {
		if (event.target.closest(editable) || event.target.isContentEditable) return;
		// Native touch callouts must not race the gesture recognizer.
		if (event.pointerType === 'touch' && event.target.closest('#main_wrapper')) {
			event.preventDefault();
			return;
		}
		if (panel?.contains(event.target) || show(event.target, event.clientX, event.clientY)) {
			cancelHold();
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	}, true);
	window.addEventListener('pointerdown', e => {
		cancelHold();
		lastDigit = null;
		if (panel?.contains(e.target)) return;
		if (!e.target.closest('#main_wrapper')) close();
		if (e.pointerType === 'touch' && e.isPrimary && e.target.closest(row + ',' + tools)) {
			pressed = e;
			hold = setTimeout(() => show(e.target, e.clientX, e.clientY), 480);
		}
	}, true);
	// Do not let the native secondary mouse press blur live text or start
	// a tool drag before its contextmenu event. Sampling owns this gesture.
	window.addEventListener('mousedown', e => {
		if (e.target.closest('#main_wrapper') && (e.button === 2 || (app.Shortcuts.is_mac && e.ctrlKey)) && canvasEnabled()) {
			e.preventDefault();
			e.stopImmediatePropagation();
		}
	}, true);
	window.addEventListener('pointermove', e => {
		// WebKit can emit a mouse move while the layers drawer is animating.
		if (pressed?.pointerId === e.pointerId && Math.hypot(e.clientX - pressed.clientX, e.clientY - pressed.clientY) > 7) cancelHold();
	}, true);
	for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, e => {
		if (pressed?.pointerId === e.pointerId) cancelHold();
	}, true);
	// The touch ends on the original row/tool. A compatibility click can hit
	// the freshly opened menu at the same coordinates and run a command.
	window.addEventListener('touchend', e => {
		if (panel && e.cancelable && e.target.closest(row + ',' + tools)) e.preventDefault();
	}, { capture: true, passive: false });
	window.addEventListener('click', e => {
		if (panel && !panel.contains(e.target)) {
			e.preventDefault();
			e.stopImmediatePropagation();
		}
	}, true);
	for (const type of ['blur', 'resize']) window.addEventListener(type, () => { cancelHold(); close(); });
	return { close, translate };
}

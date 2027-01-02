// Commands that need the active document, not the browser clipboard.
// Keep scratch pixels private to this frame, never in the Drive project.
import app from '../src/js/app.js';
import config from '../src/js/config.js';
import * as Mask from '../src/js/libs/selection-mask.js';

export const t = (vi, en) => config.LANG === 'vi' ? vi : en;
export const sampling = () => config.TOOL.name === 'clone' ||
	(config.TOOL.name === 'heal' && app.GUI.GUI_tools.tools_modules.heal.object.is_sampled());

function insert(canvas, x, y, name) {
	return app.State.do_action(new app.Actions.Insert_layer_action({
		type: 'image', name, data: canvas, x, y, width: canvas.width, height: canvas.height,
	}));
}

function stroke(width) {
	const mask = Mask.border(app.Selection.get_mask(), width, config.WIDTH, config.HEIGHT);
	if (!mask) return;
	// Mask.to_canvas can return the selection's cached canvas. Never paint into it.
	const source = Mask.to_canvas(mask);
	const canvas = document.createElement('canvas');
	canvas.width = source.width;
	canvas.height = source.height;
	const ctx = canvas.getContext('2d');
	ctx.drawImage(source, 0, 0);
	ctx.globalCompositeOperation = 'source-in';
	ctx.globalAlpha = config.ALPHA / 255;
	ctx.fillStyle = config.COLOR;
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	return insert(canvas, mask.x, mask.y, t('Viền vùng chọn', 'Selection stroke'));
}

export function contextActions() {
	let copy, background = { hex: '#ffffff', a: 255 };
	function swap() {
		const current = { hex: config.COLOR, a: config.ALPHA };
		app.GUI.GUI_colors.set_color(background);
		background = current;
	}
	function reset() { background = { hex: '#ffffff', a: 255 }; }
	function clipboard(ui, layer) {
		ui.item('copy', t('Sao chép trong dự án', 'Copy in project'), () => {
			const mask = app.Selection.get_mask();
			const canvas = app.GUI.modules['edit/copy'].get_canvas();
			copy = { canvas, x: mask?.x ?? Number(canvas.dataset.x), y: mask?.y ?? Number(canvas.dataset.y) };
		}, !layer.type || app.Layers.is_group(layer));
		ui.item('paste', t('Dán thành lớp mới', 'Paste as new layer'), () => {
			// Insert_layer_action makes its own copy for history.
			return insert(copy.canvas, copy.x, copy.y, t('Bản dán', 'Pasted layer'));
		}, !copy);
	}
	function selection(ui, layer) {
		ui.cmd('edit/selection.deselect', 'Bỏ chọn', 'Deselect');
		ui.cmd('edit/selection.invert', 'Đảo vùng chọn', 'Invert selection');
		ui.cmd('edit/selection.feather', 'Làm mềm biên…', 'Feather…');
		ui.cmd('edit/selection.expand', 'Mở rộng…', 'Expand…');
		ui.cmd('edit/selection.contract', 'Thu hẹp…', 'Contract…');
		ui.line();
		const locked = app.Layers.is_locked(layer);
		const image = layer.type === 'image' && !app.Layers.is_mask_edit(layer);
		if (image) {
			ui.cmd('layer/duplicate.via_copy', 'Sao chép thành lớp', 'Layer via copy');
			ui.cmd('layer/duplicate.via_cut', 'Cắt thành lớp', 'Layer via cut', locked);
		}
		ui.cmd('edit/fill.fill', 'Tô màu hiện tại', 'Fill with current color', locked || (!image && layer.type !== null));
		let width = 2;
		ui.number('width', t('Độ dày viền (px)', 'Stroke width (px)'), width, 1, 100, value => { width = value; });
		ui.item('stroke', t('Viền trên lớp mới', 'Stroke on new layer'), () => stroke(width));
		ui.line();
	}
	function layers(ui, target, full) {
		const selected = app.Layers.get_selected_top_layers();
		const multi = selected.length > 1 && selected.includes(target);
		const layer = multi ? config.layer : target;
		const locked = multi ? selected.some(l => app.Layers.is_locked(l)) : app.Layers.is_locked(layer);
		const group = app.Layers.is_group(layer);
		const siblings = app.Layers.get_siblings(layer);
		const below = siblings[siblings.indexOf(layer) + 1];
		ui.cmd('layer/new.new', 'Lớp mới', 'New layer');
		if (!multi) ui.cmd('layer/rename.rename', 'Đổi tên…', 'Rename…', locked);
		const duplicate = !app.Selection.has_selection() ? 'layer/duplicate.via_copy' : 'layer/duplicate.duplicate';
		ui.cmd(duplicate, multi ? 'Nhân đôi các lớp' : 'Nhân đôi lớp', multi ? 'Duplicate layers' : 'Duplicate layer');
		ui.cmd('image/transform.transform', 'Biến đổi tự do', 'Free transform', locked || !layer.type);
		if (!full) return;
		ui.line();
		ui.cmd('layer/visibility.toggle', layer.visible ? 'Ẩn' : 'Hiện', layer.visible ? 'Hide' : 'Show');
		ui.cmd('layer/lock.toggle', layer.locked ? 'Mở khóa' : 'Khóa', layer.locked ? 'Unlock' : 'Lock');
		ui.cmd('layer/group.group', 'Đưa vào nhóm', 'Group layers', locked);
		if (group && !multi) ui.cmd('layer/group.ungroup', 'Rã nhóm', 'Ungroup', locked);
		if (multi) {
			ui.cmd('layer/align.left', 'Căn trái', 'Align left', locked);
			ui.cmd('layer/align.center', 'Căn giữa ngang', 'Align horizontal centers', locked);
			ui.cmd('layer/align.middle', 'Căn giữa dọc', 'Align vertical centers', locked);
		} else {
			if (!layer.mask) ui.cmd('layer/mask.add', 'Thêm mặt nạ lớp', 'Add layer mask', locked);
			else {
				ui.cmd('layer/mask.edit', 'Chuyển ảnh / mặt nạ', 'Switch pixels / mask', locked);
				ui.cmd('layer/mask.toggle_enabled', layer.mask_enabled === false ? 'Bật mặt nạ' : 'Tắt mặt nạ',
					layer.mask_enabled === false ? 'Enable mask' : 'Disable mask', locked);
				ui.cmd('layer/mask.invert', 'Đảo mặt nạ', 'Invert mask', locked);
			}
			ui.cmd('layer/clip.clip', layer.clipped ? 'Bỏ cắt theo lớp dưới' : 'Cắt theo lớp dưới',
				layer.clipped ? 'Release clipping mask' : 'Create clipping mask', locked || (!below && !layer.clipped));
			if (layer.type && layer.type !== 'image' && !app.Layers.is_adjustment(layer)) {
				ui.cmd('layer/raster.raster', 'Chuyển thành ảnh điểm', 'Rasterize layer', locked);
			}
		}
		ui.line();
		ui.cmd('layer/move.up', 'Đưa lên', 'Bring forward', locked || (!multi && siblings[0] === layer));
		ui.cmd('layer/move.down', 'Đưa xuống', 'Send backward', locked || (!multi && !below));
		ui.cmd('layer/merge.merge', multi ? 'Gộp các lớp' : 'Gộp với lớp dưới', multi ? 'Merge layers' : 'Merge down',
			locked || (!multi && (!below || app.Layers.is_locked(below) || app.Layers.is_adjustment(below))));
		ui.cmd('layer/delete.delete', multi ? 'Xóa các lớp' : 'Xóa lớp', multi ? 'Delete layers' : 'Delete layer', locked);
	}
	function properties(ui) {
		const tools = app.GUI.GUI_tools;
		const tool = config.TOOL;
		const attrs = tool.attributes;
		const set = (key, value) => { if (config.TOOL === tool) tools.set_attribute(key, value); };
		if (tool.name === 'text') {
			const font = attrs.font;
			ui.options('font', t('Phông chữ', 'Font'), font.values().filter(v => v && !v.includes('...')),
				font.value, value => set('font', value));
			ui.number('size', t('Cỡ chữ', 'Font size'), attrs.size, 1, 999, value => set('size', value));
			for (const [key, label] of [['bold', t('Đậm', 'Bold')], ['italic', t('Nghiêng', 'Italic')], ['underline', t('Gạch chân', 'Underline')]]) {
				ui.item(key, label, () => set(key, !attrs[key].value), false, '', attrs[key].value);
			}
		} else if (tools.get_brush_attributes()) {
			if (attrs.preset) {
				const names = attrs.preset.values();
				ui.options('preset', t('Mẫu cọ', 'Preset'), names, attrs.preset.value, value => set('preset', value), true);
			}
			for (const [key, label] of [['size', t('Cỡ cọ (px)', 'Size (px)')], ['hardness', t('Độ cứng (%)', 'Hardness (%)')],
				['opacity', t('Độ đục (%)', 'Opacity (%)')], ['spacing', t('Khoảng cách (%)', 'Spacing (%)')]]) {
				const attr = attrs[key];
				if (attr != null) ui.number(key, label, attr.value ?? attr, attr.min ?? 1, attr.max ?? 999, value => set(key, value));
			}
			ui.cmd('edit/colors.swap', 'Đổi màu trước / sau', 'Swap foreground / background');
			ui.item('tool/default_color', t('Màu mặc định', 'Default colors'), () => {
				reset();
				app.Shortcuts.run('tool/default_color');
			}, false, app.Shortcuts.get_label('tool/default_color'));
		} else return false;
		ui.line();
		return true;
	}
	function guides(ui) {
		const settings = app.GUI.Tools_settings;
		const guides = app.GUI.modules['view/guides'];
		for (const [unit, abbr] of Object.entries(settings.default_units_config)) {
			const vi = { pixels: 'Điểm ảnh', inches: 'Inch', centimeters: 'Xentimét', millimetres: 'Milimét' };
			ui.item(unit, t(vi[unit], unit[0].toUpperCase() + unit.slice(1)), () => {
				settings.save_setting('default_units', unit);
				settings.save_setting('default_units_short', abbr);
				app.GUI.GUI_status_bar.update_units();
				config.need_render = true;
			}, false, '', settings.get_setting('default_units') === unit);
		}
		ui.line();
		ui.cmd('view/guides.insert', 'Thêm đường dóng…', 'New guide…');
		ui.cmd('view/guides.toggle', config.guides_enabled ? 'Ẩn đường dóng' : 'Hiện đường dóng', config.guides_enabled ? 'Hide guides' : 'Show guides');
		ui.item('lock-guides', t('Khóa kéo đường dóng', 'Lock guide dragging'), () => { guides.locked = !guides.locked; }, false, '', !!guides.locked);
		ui.cmd('view/guides.remove', 'Xóa tất cả đường dóng', 'Clear guides', guides.locked || !config.guides.length);
		ui.cmd('view/ruler.ruler', 'Ẩn thước', 'Hide rulers');
	}
	return { layers, properties, selection, guides, clipboard, swap, reset };
}

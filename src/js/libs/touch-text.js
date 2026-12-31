// The native IME edits the same text repeatedly, sometimes across multiple
// compositions. Keep its UTF-16 offsets in sync with the rich text layer.
function offset(doc, position) {
	let index = position.character;
	for (let line = 0; line < position.line; line++) index += doc.get_line_character_count(line) + 1;
	return index;
}

function position(value, index) {
	const lines = value.slice(0, index).split('\n');
	return [lines.length - 1, lines[lines.length - 1].length];
}

function select(editor, value, start, end) {
	editor.selection.set_position(...position(value, start));
	if (end > start) editor.selection.set_position(...position(value, end), true);
}

// Anchor repeated characters at the native caret. Expand either edge of a
// partially replaced emoji/combining sequence to an editor letter boundary.
function changedRange(editor, before, after, caret) {
	const doc = editor.document;
	const limit = Math.min(offset(doc, editor.selection.start), caret);
	let start = 0;
	while (start < limit && before[start] === after[start]) start++;
	let end = before.length;
	let to = after.length;
	while (end > start && to > caret && before[end - 1] === after[to - 1]) {
		end--;
		to--;
	}
	const [line, col] = position(before, start);
	const edge = doc.get_letter_edge(line, col, 0);
	if (edge > col) start -= col - doc.get_letter_edge(line, col, -1);
	const [last, tail] = position(before, end);
	const extra = doc.get_letter_edge(last, tail, 0) - tail;
	return { start, end: end + extra, text: after.slice(start, to + extra) };
}

// Replacing the first letter in a styled span via delete + insert would
// inherit the style of the previous span. Keep such replacements atomic.
function replace(editor, text) {
	const { document: doc, selection: { start, end } } = editor;
	if (!text) return editor.delete_selection();
	if (start.line === end.line && start.character < end.character && !doc.queuedMetaChanges && !text.includes('\n')) {
		let index = 0;
		for (const span of doc.lines[start.line]) {
			if (index <= start.character && end.character <= index + span.text.length) {
				span.text = span.text.slice(0, start.character - index) + text + span.text.slice(end.character - index);
				editor.hasValueChanged = true;
				doc.on_change();
				return;
			}
			index += span.text.length;
		}
	}
	editor.insert_text_at_current_position(text);
}

export function touchText(tool) {
	const field = tool.textarea;
	const wrapper = document.getElementById('main_wrapper');
	const canvas = document.getElementById('canvas_minipaint');
	let viewport = null;
	let caret;
	let shift = 0;
	let frame = 0;
	function pan(next) {
		if (next === shift) return;
		shift = next;
		if (shift) wrapper.style.setProperty('--typing-offset', '0 ' + shift + 'px');
		else wrapper.style.removeProperty('--typing-offset');
		// Keep pointer hit testing aligned with both canvas planes.
		tool.Base_layers.Base_gui.check_canvas_offset();
	}
	function reveal() {
		if (frame || !caret || !tool.focused) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			if (!caret || !tool.focused) return;
			const view = window.visualViewport;
			const bounds = wrapper.getBoundingClientRect();
			const top = Math.max(bounds.top, viewport?.top ?? view?.offsetTop ?? 0) + 6;
			const bottom = Math.min(bounds.bottom, viewport?.bottom ??
				((view?.offsetTop ?? 0) + (view?.height ?? innerHeight))) - 6;
			const base = canvas.getBoundingClientRect().top + canvas.clientTop - shift;
			// Move only the displayed canvas. Never change layer geometry, zoom
			// or exported pixels to accommodate a keyboard.
			const min = top - base - caret.top;
			const max = bottom - base - caret.bottom;
			pan(Math.round(Math.max(min, Math.min(0, max))));
		});
	}
	if (window === window.top) {
		window.visualViewport?.addEventListener('resize', reveal);
		window.visualViewport?.addEventListener('scroll', reveal);
	}
	let owner = null;
	let value = '';
	let composing = false;
	let firstUpdate = false;

	// Seed only when the canvas changes the caret, selection, layer or history.
	// Reassigning value after each keystroke breaks Gboard's replacement range.
	function sync() {
		const layer = tool.get_typing_layer();
		if (!tool.focused || !layer) return;
		const editor = tool.get_editor(layer);
		if (composing && editor === owner) return;
		owner = editor;
		composing = false;
		const { document: doc, selection } = editor;
		value = doc.lines.map((_, line) => doc.get_line_text(line)).join('\n');
		if (field.value !== value) field.value = value;
		field.setSelectionRange(offset(doc, selection.start), offset(doc, selection.end),
			selection.isActiveSideEnd ? 'forward' : 'backward');
	}

	function apply() {
		const layer = tool.get_typing_layer();
		const editor = owner;
		if (!editor || !layer || tool.get_editor(layer) !== editor || layer !== tool.focused_layer) return;
		const next = field.value;
		if (next === value) {
			select(editor, value, field.selectionStart, field.selectionEnd);
			return;
		}
		const { start, end, text } = changedRange(editor, value, next, field.selectionEnd);
		if (!composing || firstUpdate) {
			tool.save_typing_step(editor, composing ? 'composition' : text ? 'type' : 'delete',
				composing || /^\s/.test(text));
			firstUpdate = false;
		}
		select(editor, value, start, end);
		replace(editor, text);
		value = next;
		select(editor, value, field.selectionStart, field.selectionEnd);
		tool.Base_layers.render();
		tool.extend_fixed_bounds(layer, editor);
	}

	field.addEventListener('compositionstart', () => {
		composing = true;
		firstUpdate = true;
	});
	field.addEventListener('input', apply);
	field.addEventListener('compositionend', () => {
		// WebKit can deliver the last input before or after compositionend.
		apply();
		composing = false;
	});
	return {
		sync,
		viewport(bounds) {
			viewport = bounds;
			reveal();
		},
		caret(bounds) {
			if (!bounds || (caret?.top === bounds.top && caret.bottom === bounds.bottom)) return;
			caret = bounds;
			reveal();
		},
		get composing() { return composing; },
		blur() {
			cancelAnimationFrame(frame);
			frame = 0;
			caret = null;
			pan(0);
			if (composing) apply();
			owner = null;
			composing = false;
			field.value = value = '';
		},
	};
}

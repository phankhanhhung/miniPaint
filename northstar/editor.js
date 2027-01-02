import theme from './editor-theme.js';

// The engine installs its theme at startup. Keep both user-selectable themes
// and the platform CSP. Do not change the canvas or the tool hit areas.
export default theme + `
html body:is(.theme-dark,.theme-light) {
  --text-color: var(--ec-text);
  --text-color-muted: var(--ec-muted);
  --link-color: var(--ec-accent);
  --section-background-color: var(--ec-surface);
  --block-background-color: var(--ec-surface);
  --header-background-color: var(--ec-surface-2);
  --button-background-color: var(--ec-surface-2);
  --button-background-color-hover: var(--ec-accent-soft);
  --button-background-color-active: var(--ec-accent-soft);
  --button-text-color-active: var(--ec-accent);
  --button-border-radius: var(--ec-radius-s);
  --input-background-color: var(--ec-surface-2);
  --input-background-color-hover: var(--ec-accent-soft);
  --input-text-color: var(--ec-text);
  --input-border-color: var(--ec-line);
  --input-border-color-active: var(--ec-accent);
  --input-group-border-color: var(--ec-line);
  --input-border-radius: var(--ec-radius-s);
  --menu-background-color: var(--ec-surface);
  --menu-text-color: var(--ec-text);
  --menu-dropdown-background-color: var(--ec-surface);
  --menu-dropdown-border-color: var(--ec-line);
  --menu-dropdown-divider-color: var(--ec-border);
  --menu-dropdown-text-color: var(--ec-text);
  --menu-dropdown-text-muted-color: var(--ec-muted);
  --menu-dropdown-hover-background-color: var(--ec-accent-soft);
  --menu-dropdown-hover-text-color: var(--ec-accent);
  --background-color-active: var(--ec-accent-soft);
  --background-color-hover: var(--ec-surface-2);
  --text-color-active: var(--ec-accent);
  --border-color: var(--ec-border);
  accent-color: var(--ec-accent);
}
#tools_container .item, #layers .item, #history_list .item {
  border-radius: var(--ec-radius-s);
}
#tools_container .item.active, #layers .item.active {
  box-shadow: inset 0 0 0 1px var(--ec-accent);
}
.sidebar_right .block[data-panel], .floating_panels .block[data-panel] {
  border-radius: var(--ec-radius-m);
  background-color: var(--ec-surface);
}
#main_menu > ul.menu_dropdown {
  border-radius: var(--ec-radius-m);
  box-shadow: 0 0 0 1px var(--ec-line), var(--ec-shadow-2);
}
#main_menu .menu_dropdown a { border-radius: var(--ec-radius-s); }
#popups .popup {
  border-radius: var(--ec-radius-l);
  border-color: var(--ec-line);
}
#popups .popup:not(.no_overlay) {
  box-shadow: 0 0 0 4000px var(--ec-veil), var(--ec-shadow-3);
}
#popups .popup h2 { background-color: var(--ec-surface-2); }
#popups .dialog_content { overscroll-behavior: contain; }
#ns-layer-menu:before { display: none; }
#ns-layer-menu { color: var(--ec-text); font: bold 10px/1 system-ui, sans-serif; }
#ns-layer-menu[aria-expanded="true"] { color: var(--ec-accent); background-color: var(--ec-accent-soft); }
#ns-context {
  position: fixed; z-index: 100000; inset: 5px auto auto 5px; outline: none;
  display: flex; flex-direction: column; gap: 1px;
  box-sizing: border-box; width: min(286px, 100vw - 10px);
  max-height: calc(100vh - 10px); overflow: auto; overscroll-behavior: contain;
  background: var(--ec-surface); border: 1px solid var(--ec-line);
  color: var(--ec-text); padding: 5px; border-radius: var(--ec-radius-m);
  box-shadow: var(--ec-shadow-3); text-align: left;
  font: 13px/1.35 system-ui, sans-serif; user-select: none;
}
#ns-context > * { flex: none; box-sizing: border-box; }
#ns-context strong {
  padding: 6px 10px 8px; color: var(--ec-muted); overflow: hidden;
  white-space: nowrap; text-overflow: ellipsis; font-weight: 600;
}
#ns-context hr { margin: 4px 7px; border: 0; height: 1px; background: var(--ec-border); }
#ns-context :is(button,label) {
  position: relative; display: flex; gap: 8px; align-items: center;
  width: 100%; min-height: 30px; height: auto; margin: 0; padding: 5px 10px 5px 23px;
  background: none; border: 0; border-radius: var(--ec-radius-s); box-shadow: none;
  text-align: left; white-space: normal; font: inherit; color: inherit;
}
#ns-context span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
#ns-context button[aria-checked=true]::before { content: '✓'; position: absolute; left: 6px; color: var(--ec-accent); }
#ns-context button:disabled { opacity: .48; }
#ns-context button:enabled:is(:hover,:focus) { background: var(--ec-accent-soft); color: var(--ec-accent); }
#ns-context button[data-command="layer/delete.delete"]:enabled { color: #f88e93; }
body.theme-light #ns-context button[data-command="layer/delete.delete"]:enabled { color: #ae2331; }
#ns-context kbd { color: var(--ec-muted); white-space: nowrap; font: 12px system-ui, sans-serif; }
#ns-context :is(input,select) {
  width: 42%; max-width: 138px; min-width: 0; height: 28px; margin: 0;
  border: 1px solid var(--ec-line); border-radius: var(--ec-radius-s);
  background: var(--ec-surface-2); color: var(--ec-text); font: inherit; padding: 0 5px;
}
#ns-context :focus-visible { outline: 2px solid var(--ec-accent); outline-offset: -2px; }
@media (pointer:coarse) {
  #ns-context :is(button,label) { min-height: 42px; }
  #ns-context :is(input,select) { height: 34px; font-size: 16px; }
}
@media print { #ns-context { display: none; } }
body :is(#popups, #main_menu, .sidebar_right, .submenu, .floating_panels)
  :is(a,button,select,input,textarea):focus-visible {
  outline: 2px solid var(--ec-accent);
  outline-offset: -2px;
}
`;

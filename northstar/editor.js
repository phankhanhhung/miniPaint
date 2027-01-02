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
body :is(#popups, #main_menu, .sidebar_right, .submenu, .floating_panels)
  :is(a,button,select,input,textarea):focus-visible {
  outline: 2px solid var(--ec-accent);
  outline-offset: -2px;
}
`;

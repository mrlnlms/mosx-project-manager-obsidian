// Os menus de contexto. O Electron guarda os nativos depois de fechados, com a ação de cada opção, e ela seguraria
// na memória a tela inteira onde o menu foi aberto. Fechado o menu, as ações saem dele. Partes internas, conferidas no Obsidian 1.16.2.
import { Menu } from "obsidian";

interface MenuInside {
  items?: { callback?: unknown; submenu?: MenuInside | null }[];
}

/** O menu nativo avisa que fechou antes de avisar a escolha. */
const AFTER_CLICK_MS = 5000;

function release(menu: MenuInside): void {
  for (const item of menu.items ?? []) {
    if (item.submenu) release(item.submenu);
    item.callback = null;
  }
}

export function newMenu(): Menu {
  const menu = new Menu();
  menu.onHide(() => window.setTimeout(() => release(menu as unknown as MenuInside), AFTER_CLICK_MS));
  return menu;
}

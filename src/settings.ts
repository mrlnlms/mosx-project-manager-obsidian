import { App, PluginSettingTab, Setting, normalizePath } from "obsidian";
import { setHubViews } from "./bases/hub";
import type WorkItemsPlugin from "./main";
import type { PROJECT_COLORS } from "./model/types";
import { StatusesModal } from "./ui/statuses";

export interface WorkItemsSettings {
  projectFolder: string;
  meetingFolder: string;
  taskFolder: string;
  /** 0 = domingo, 1 = segunda. */
  weekStart: 0 | 1;
  showCancelled: boolean;
  /** Onde o hub mostra as visualizações: no seletor da barra ou em abas acima dela. */
  hubViews: "menu" | "tabs";
  /** Onde abre o item clicado no hub: no lugar do próprio hub ou no painel lateral. */
  itemPages: "panel" | "hub";
  /** Status criados pelo usuário, na ordem em que nasceram. */
  statuses: string[];
  /** Cor e o que conta como feito, por nome. Quem não está aqui é roxo e em aberto. */
  statusLooks: Record<string, Partial<StatusLook>>;
}

export interface StatusLook {
  color: (typeof PROJECT_COLORS)[number];
  done: boolean;
}

export const DEFAULT_SETTINGS: WorkItemsSettings = {
  projectFolder: "Projetos",
  meetingFolder: "Reuniões",
  taskFolder: "Tarefas",
  weekStart: 1,
  showCancelled: false,
  hubViews: "menu",
  itemPages: "panel",
  statuses: [],
  statusLooks: {},
};

function folder(v: string, fallback: string): string {
  const p = normalizePath(v.trim());
  return p && p !== "/" ? p : fallback;
}

export class WorkItemsSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: WorkItemsPlugin,
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();

    const folders: ["projectFolder" | "meetingFolder" | "taskFolder", string, string][] = [
      ["projectFolder", "Pasta das notas de projeto", DEFAULT_SETTINGS.projectFolder],
      ["meetingFolder", "Pasta das notas de reunião", DEFAULT_SETTINGS.meetingFolder],
      ["taskFolder", "Pasta das notas de tarefa e atividade", DEFAULT_SETTINGS.taskFolder],
    ];
    for (const [key, name, def] of folders) {
      new Setting(containerEl).setName(name).addText((t) =>
        t.setPlaceholder(def).setValue(s[key]).onChange(async (v) => {
          s[key] = folder(v, def);
          await this.plugin.saveSettings();
        }),
      );
    }

    new Setting(containerEl).setName("Primeiro dia da semana").setDesc("Usado no calendário.").addDropdown((d) =>
      d
        .addOption("1", "Segunda-feira")
        .addOption("0", "Domingo")
        .setValue(String(s.weekStart))
        .onChange(async (v) => {
          s.weekStart = v === "0" ? 0 : 1;
          await this.plugin.saveSettings();
        }),
    );

    new Setting(containerEl)
      .setName("Status")
      .setDesc("Criar, renomear, escolher a cor e o que conta como feito.")
      .addButton((b) => b.setButtonText("Gerenciar…").onClick(() => new StatusesModal(this.plugin).open()));

    new Setting(containerEl).setName("Visualizações do hub").setDesc("Como trocar entre Início, Tabela, Quadro… no hub de projetos.").addDropdown((d) =>
      d
        .addOption("menu", "Seletor")
        .addOption("tabs", "Abas")
        .setValue(s.hubViews)
        .onChange((v) => setHubViews(this.plugin, v === "tabs" ? "tabs" : "menu")),
    );

    new Setting(containerEl).setName("Itens clicados no hub").setDesc("Onde abre a página do item.").addDropdown((d) =>
      d
        .addOption("panel", "No painel lateral")
        .addOption("hub", "No próprio hub")
        .setValue(s.itemPages)
        .onChange(async (v) => {
          s.itemPages = v === "hub" ? "hub" : "panel";
          await this.plugin.saveSettings();
        }),
    );

    new Setting(containerEl)
      .setName("Mostrar cancelados por padrão")
      .setDesc("Quando o bloco não define status, incluir itens cancelados.")
      .addToggle((t) =>
        t.setValue(s.showCancelled).onChange(async (v) => {
          s.showCancelled = v;
          await this.plugin.saveSettings();
        }),
      );
  }
}

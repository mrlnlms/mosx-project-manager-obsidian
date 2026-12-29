import { App, PluginSettingTab, Setting, normalizePath } from "obsidian";
import { setHubViews } from "./bases/hub";
import type WorkItemsPlugin from "./main";

export interface WorkItemsSettings {
  dataFolder: string;
  projectFolder: string;
  meetingFolder: string;
  taskFolder: string;
  /** 0 = domingo, 1 = segunda. */
  weekStart: 0 | 1;
  showCancelled: boolean;
  /** Onde o hub mostra as visualizações: no seletor da barra ou em abas acima dela. */
  hubViews: "menu" | "tabs";
}

export const DEFAULT_SETTINGS: WorkItemsSettings = {
  dataFolder: "_data",
  projectFolder: "Projetos",
  meetingFolder: "Reuniões",
  taskFolder: "Tarefas",
  weekStart: 1,
  showCancelled: false,
  hubViews: "menu",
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

    new Setting(containerEl)
      .setName("Pasta de dados")
      .setDesc("Onde fica o items.jsonl. Ao mudar, os dados são recarregados da nova pasta (o arquivo é criado vazio se não existir).")
      .addText((t) =>
        t.setPlaceholder("_data").setValue(s.dataFolder).onChange(async (v) => {
          s.dataFolder = folder(v, DEFAULT_SETTINGS.dataFolder);
          await this.plugin.saveSettings();
        }),
      )
      .addButton((b) => b.setButtonText("Aplicar").onClick(() => this.plugin.switchDataFolder()));

    const folders: [keyof WorkItemsSettings, string, string][] = [
      ["projectFolder", "Pasta das notas de projeto", DEFAULT_SETTINGS.projectFolder],
      ["meetingFolder", "Pasta das notas de reunião", DEFAULT_SETTINGS.meetingFolder],
      ["taskFolder", "Pasta das notas de tarefa e atividade", DEFAULT_SETTINGS.taskFolder],
    ];
    for (const [key, name, def] of folders) {
      new Setting(containerEl).setName(name).addText((t) =>
        t.setPlaceholder(def).setValue(String(s[key])).onChange(async (v) => {
          (s[key] as string) = folder(v, def);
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

    new Setting(containerEl).setName("Visualizações do hub").setDesc("Como trocar entre Início, Tabela, Quadro… no hub de projetos.").addDropdown((d) =>
      d
        .addOption("menu", "Seletor")
        .addOption("tabs", "Abas")
        .setValue(s.hubViews)
        .onChange((v) => setHubViews(this.plugin, v === "tabs" ? "tabs" : "menu")),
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

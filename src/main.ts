import { Notice, Plugin } from "obsidian";

export default class WorkItemsPlugin extends Plugin {
  override async onload(): Promise<void> {
    this.addCommand({
      id: "ping",
      name: "Teste: ping",
      callback: () => new Notice("Work Items carregado"),
    });
  }
}

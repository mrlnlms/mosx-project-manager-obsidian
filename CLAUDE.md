# Work Items — plugin Obsidian

Plugin Obsidian (`id: work-items`) de gestão de projetos: itens leves (projetos, atividades, reuniões, tarefas) num único `_data/items.jsonl` dentro do vault, com views embutidas editáveis (tabela, Kanban, árvore, calendário, Gantt) via blocos de código `items` e `item`.

**`SPEC.md` descreve o produto como ele é hoje.** Toda mudança de comportamento atualiza a seção correspondente no mesmo commit. O que o usuário decide vale mais que a spec: não usá-la como argumento contra uma mudança.

---

## Layout do repositório

```
Project Manager/            raiz do repo
  SPEC.md                   comportamento atual (ler a seção da área antes de mexer)
  CLAUDE.md                 regras de trabalho
  COMO-USAR.md              guia de uso
  src/                      código (estrutura em SPEC §8)
  tests/                    vitest, fixture = samples/items.jsonl
  samples/items.jsonl       fixture oficial (120 itens)
  scripts/                  seed do vault de dev e smoke no Obsidian
  Vault/                    vault de desenvolvimento (abre no Obsidian)
```

### Vault de desenvolvimento

- `Vault/` inteiro fica no `.gitignore`: o seed gera tudo. **Os dados que estão lá são do usuário**: não rodar o seed sem pedir, porque ele sobrescreve `_data/items.jsonl`, as notas da amostra e `Hub.md`.
- O seed não apaga nada: notas extras, config do Obsidian e plugins de dev ficam, e `community-plugins.json` é mesclado.
- `Vault/_smoke/` é do smoke, reescrita a cada execução.

---

## Loop de desenvolvimento

- `npm run dev` — esbuild em watch. Saída (`main.js`) vai **direto** para `Vault/.obsidian/plugins/work-items/`, junto com cópia de `manifest.json` e `styles.css`. Evitar symlink: não está verificado que o watcher do Obsidian segue symlink dentro de `.obsidian/`.
- `npm run build` — build de produção (tsc --noEmit + esbuild minificado).
- `npm test` — vitest.
- `npm run seed` (`scripts/seed-dev-vault.mjs`) — (re)gera dados e notas do vault de dev. Com o Obsidian aberto, plugin novo só aparece depois de `app.plugins.loadManifests()` + `enablePluginAndSave('work-items')` (via `obsidian eval`).

### Smoke em runtime: CLI do Obsidian

`obsidian` (em `~/.local/bin`, app 1.16) fala com o app aberto. Sempre com `vault=Vault`:

- `obsidian vault=Vault eval code="<expr>"` — avalia JS no app (expressão; sem `return` no topo, usar IIFE async para `await`).
- `obsidian vault=Vault dev:errors` / `dev:console level=warn` — erros e console capturados.
- `obsidian vault=Vault dev:screenshot path=<arquivo>` — screenshot.
- `obsidian vault=Vault open path="Projetos/…md"`, `command id=work-items:<id>`, `plugin:reload id=work-items`.

**`npm run smoke`** (depois de `npm run build`, com o Obsidian aberto): exercita as views no app real em ~6 s, com dados próprios em `Vault/_smoke/`, sem tocar nos dados nem nas configurações do usuário. Interação nova de view ganha um cenário em `scripts/smoke.mjs`.

Armadilhas do smoke manual (verificadas):

- `dev:screenshot` devolve frame velho com a janela em segundo plano: rodar antes `dev:cdp method=Emulation.setFocusEmulationEnabled params='{"enabled":true}'`.
- macOS usa menus nativos: `Menu` não aparece no DOM. Para clicar em itens de menu no teste, `app.vault.setConfig('nativeMenus', false)` e depois remover a chave.
- Live Preview só monta os blocos visíveis: rolar o editor (`editor.scrollIntoView`) antes de procurar um bloco mais abaixo.
- Comandos `editorCallback` não agem com a nota em modo leitura.
- Nota em modo leitura tem duas cópias do bloco (a do editor fica escondida, com `getBoundingClientRect` zerado): procurar dentro de `.markdown-preview-view`.
- Arrastar no Gantt com evento sintético falha no `setPointerCapture` (o `npm run smoke` o contorna). Com mouse real: `dev:cdp method=Input.dispatchMouseEvent`. O ponto precisa estar na área visível do `.wi-gantt` (rolar antes).
- Mouse via CDP divide o ponteiro com o usuário: se ele mexer no Obsidian durante o teste, os eventos se misturam (arraste segue o cursor dele). Checar antes se a janela está em uso.
- O processo `obsidian` às vezes imprime a resposta e não encerra: em script, usar timeout e aproveitar o stdout já recebido. Promise rejeitada no `eval` também pode não responder: envolver em `try/catch`.
- Fechar modal: `.modal .modal-header-button` (não existe `.modal-close-button` no 1.16).
- Renomear pasta dispara `vault.on('rename')` para cada arquivo dentro dela.

### Plugins de dev instalados em `Vault/`

| Plugin | Para quê |
|---|---|
| `hot-reload` (pjeby) | Recarrega o plugin quando `main.js`/`styles.css` mudam. Só observa pastas de plugin que têm `.git` ou um arquivo `.hotreload` — o seed/build deve criar `Vault/.obsidian/plugins/work-items/.hotreload` (vazio). |
| `obsidian42-brat` | Instalar versões beta de plugins a partir do GitHub (teste da release). |
| `dataview` | Já estava no vault. Não é dependência do plugin; útil só para inspecionar. |

### Hot-reload preserva o módulo JS

Desabilitar/reabilitar descarta a classe do plugin, mas o módulo continua carregado: estado em module scope (`Map`, `WeakMap`, arrays, singletons) sobrevive entre reloads. Não guardar estado de sessão em module scope; se inevitável, resetar no `onunload`. Store, fila de escrita, timers de polling e listeners vivem na instância do plugin.

---

## Regras de arquitetura

- **`model/` e `store/` não importam `obsidian`.** Módulos puros, testáveis com vitest. Disco só via `Storage`, notas de projeto só via `ProjectNotes`, cada uma com implementação em memória para os testes.
- **Zero dependências de runtime.** Tabela, Kanban, calendário e Gantt feitos à mão (DOM/CSS/SVG). Dev deps livres.
- **Mobile:** `isDesktopOnly: false`. Nada de `fs`, `path`, `process`, `require('electron')` no código de produção.
- **CSS:** só variáveis do tema do Obsidian; toda classe com prefixo `wi-`.
- **Verificar na API real do Obsidian** (`obsidian.d.ts` em `node_modules/obsidian`, ou teste no vault). Não inventar método.
- **Fora do escopo (SPEC §2) é fora do escopo.** Mas nenhuma decisão pode impedir o que está em SPEC §12 (Google Calendar via `event_id`, projeção para planilha, espelho no frontmatter). Mudanças no esquema só aditivas.

### Dados (resumo — detalhes em SPEC §3 e §4)

- Ordem de chaves fixa ao serializar; chaves desconhecidas preservadas, depois das conhecidas, na ordem original. `event_id` sempre preservado.
- `path` nunca é armazenado; é calculado.
- Ordem das linhas não tem significado (filho pode vir antes do pai). Id repetido: vale o maior `updated`. Linha inválida: ignorar com `console.warn`.
- Edição atualiza a linha **no lugar**; item novo vai ao **fim**. Diff mínimo é critério de aceite.
- Escrita por fila serial + debounce ~300 ms + flush no `onunload`. **Nunca gravar o JSONL com `write` direto:** só por `Storage.process`, que mescla o que mudou no disco (SPEC §4).
- Mudança externa: **não depender de `vault.on('modify')` para `.jsonl`**. Comparar `mtime` via `adapter.stat` no focus da janela e a cada ~5 s enquanto houver view montada e aba visível.

### Datas

- `YYYY-MM-DD` é data local. **Nunca** `new Date("YYYY-MM-DD")` (interpreta como UTC). Montar com `new Date(y, m - 1, d)`.
- Comparar strings ISO lexicograficamente é correto.
- "Hoje" nos testes/aceites é `2026-12-18` — os testes devem injetar a data, não depender do relógio.

### Blocos e views

- Cada bloco renderizado usa `MarkdownRenderChild`; todo listener/timer é removido no `onunload` dele (Live Preview monta e desmonta blocos várias vezes).
- **Não re-renderizar com campo focado dentro do bloco**: aplicar a atualização pendente no blur.
- Erro de config ou `item_id` ausente vira mensagem dentro do bloco, nunca exceção.

---

## Verificação

Antes de dar uma mudança por pronta: `npm test`, `npm run build` e `npm run smoke`.

- Os números de aceite (SPEC §10) são asserções literais nos testes.
- Mudou store ou notas de projeto: rodar o teste de sequências aleatórias também com milhares de sementes: `SEEDS=6000 npx vitest run tests/projects.test.ts`.
- Vitest valida `model/` e `store/`; blocos, views, foco e `adapter` só o smoke. O que nenhum dos dois cobre (menus, toque, celular, aparência) é testado à mão ou relatado como não testado. "N testes verdes" não é critério de pronto.

---

## Convenções

- TypeScript strict. Sem `any` que dê para tipar; sem `as` escondendo shape errado.
- Commits: `~/.claude/scripts/commit.sh "mensagem"` (nunca `git commit` direto). Conventional commits em português (`feat:`, `fix:`, `chore:`, `test:`, `docs:`, `refactor:`), sem emoji.
- Textos de interface em português ("+ Adicionar", "Mover para…", "Recarregar dados").
- Não criar docs avulsos em `docs/`. Decisão de comportamento entra na `SPEC.md`; regra de trabalho, neste arquivo.

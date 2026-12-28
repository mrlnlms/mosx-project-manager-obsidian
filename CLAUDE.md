# Work Items — plugin Obsidian

Plugin Obsidian (`id: work-items`) de gestão de projetos: itens leves (projetos, atividades, reuniões, tarefas) num único `_data/items.jsonl` dentro do vault, com views embutidas editáveis (tabela, Kanban, árvore, calendário, Gantt) via blocos de código `items` e `item`.

**`SPEC.md` foi o guia de partida, anterior à implementação.** O que vale é o comportamento atual e o que o usuário decide daqui pra frente (registrado em §Desvios da spec). Não usar a spec como argumento contra uma mudança; consultar só para contexto do que ainda não foi revisto.

---

## Layout do repositório

```
Project Manager/            raiz do repo
  SPEC.md                   especificação completa (ler inteira antes de codar)
  CLAUDE.md
  src/                      código (estrutura em SPEC §8)
  tests/                    vitest, fixture = samples/items.jsonl
  samples/items.jsonl       fixture oficial (120 itens)
  scripts/seed-dev-vault.mjs
  Vault/                    vault de desenvolvimento (abre no Obsidian)
```

### Desvios da spec

- **Vault de dev é `Vault/`, não `dev-vault/`.** O vault já existe com plugins de dev instalados. Onde a spec diz `dev-vault/`, ler `Vault/`.
- **O seed não apaga nada.** A spec pede seed idempotente que "reinicia o vault a partir das amostras". Aqui o seed **sobrescreve** os arquivos que gera (`_data/items.jsonl`, as 14 notas da amostra, `Hub.md`) e não remove arquivos extras (notas criadas durante testes ficam). A config do Obsidian e os plugins de dev (`hot-reload`, `obsidian42-brat`, `dataview`) são preservados. `community-plugins.json` é mesclado (acrescenta `work-items`, mantém o resto).
- **`Storage` sem `rename` e sem `list`, com `mkdir`.** Nada no plugin lista pastas. A escrita do JSONL é direta (SPEC §4 permite): a doc do `adapter.rename` não garante sobrescrever o destino em todas as plataformas. `mkdir` cobre "criar a pasta se preciso".
- **Lacunas preenchidas:** reunião criada sem data recebe hoje 09:00–10:00 (a spec exige início e fim com hora, mas "+ Adicionar" não pede data). Linha inválida (JSON quebrado, sem id, tipo/status desconhecido, título vazio) é ignorada no índice mas **preservada** no arquivo ao reescrever. Regras de data/hierarquia só são checadas nas mutações, não no carregamento.
- **Abas no bloco `items` (pedido do usuário, além da spec):** chave `views:` com lista curta (`views: [table, kanban]`) ou de mapas (`name`, `view` e chaves próprias). Chaves de fora de `views` valem para todas as abas; as da aba sobrescrevem. `view` e `views` juntos é erro. A aba escolhida é lembrada por nota + hash do conteúdo do bloco, em `data.json` (`tabs`). O template de projeto/atividade usa **um** bloco com 4 abas (Em aberto, Quadro, Cronograma, Calendário) no lugar das 4 seções da SPEC §7.
- **Dependências (pedido do usuário, além da spec):** campo `depends_on: string[]` (ids que precisam terminar antes de o item começar, fim → início). Aditivo: só é gravado quando não está vazio, depois de `deleted`. `canDepend` recusa auto-dependência, ancestral/descendente, repetida e ciclo. Pré-requisito excluído é ignorado na exibição (o id continua na linha). Status não muda sozinho. Coluna `depends` na tabela, campo "Depende de" no bloco `item` e no painel lateral, "Adicionar dependência…" no menu.
- **Gantt editável (a SPEC §2/§6.2 dizia somente leitura):** arrastar a barra move as datas; as bordas mudam início/fim (sem cruzar a outra data); reunião move inteira mantendo horário. Clique sem arrastar abre o painel lateral. A bolinha na ponta direita da barra, arrastada até outra linha, faz aquela linha depender desta. Setas fim → início; vermelhas quando o dependente começa antes do fim do pré-requisito; clique na seta → "Remover dependência". Durante o arraste o bloco não re-renderiza (`.wi-drag-active`).
- **Ordem manual e tipo editável (pedido do usuário, além da spec):** campo `order: number` (aditivo, gravado depois de `depends_on`, só quando existe). Irmãos com `order` vêm antes, em ordem crescente; sem `order`, a regra da spec (start, created). `store.reorder(id, pai, índice)` renumera os irmãos 1..n e reescreve só as linhas cuja posição mudou. Na tabela com `sort: tree`: alça à esquerda; soltar no meio de uma linha põe dentro dela (último filho); entre linhas, a altura escolhe a posição e o deslocamento horizontal o recuo, limitado pelas vizinhas; etiqueta segue o cursor; a nota rola perto das bordas. `reorder` (arraste e Tab) converte atividade em tarefa quando o novo pai não é projeto, com aviso — "Mover para…" continua estrito, seta para recolher filhos, Tab/Shift+Tab no título para recuar/avançar (Shift+Tab não sai do escopo do bloco). Coluna `type` vira seletor com `typeChoices`: projeto/atividade/tarefa válidos no lugar (atividade só sob projeto, projeto só sem pai, item com atividades dentro só projeto); reunião entra sempre (pode ficar em qualquer nível): virar reunião põe o dia do item (início, senão fim, senão hoje) das 09:00 às 10:00; voltar de reunião deixa só o dia. O id mantém o prefixo antigo (exceto ao virar ou deixar de ser projeto, ver "Projeto com ou sem nota") e o `event_id` é preservado.
- **Calendário em barras, com arraste (pedido do usuário, além da spec):** cada semana é uma grade; o item vira barra contínua entre o primeiro e o último dia em que aparece (`weekSegments`), em até 3 faixas, o resto em "+N". Faixas por prioridade: reunião, tarefa, atividade, projeto. Arrastar a barra move o item (mantém duração e horário); com `date_field: span`, as bordas esticam/encolhem e item de um dia ganha início e fim (`calendarDrag`). Durante o arraste, uma barra de pré-visualização (com as datas novas) vai para os dias/semana sob o cursor; a original fica apagada. Clique sem arrastar abre o painel lateral. `date_field` tem padrão `span` (período inteiro); `end` ou `start` só quando escrito no bloco. O template de projeto/atividade usa `date_field: span` na aba Calendário e `types: [task, meeting]` no Quadro; as 5 notas de projeto do vault foram atualizadas (só o trecho idêntico ao template).
- **Largura total (pedido do usuário, além da spec):** chave `width: readable | full` no bloco `items` (padrão `readable`), no bloco inteiro ou por aba. `full` faz o bloco ocupar a largura do painel com o "Readable line length" ligado; o resto da nota segue na coluna. Dentro de callout fica na largura do callout. Só CSS (`.wi-full-width`, container query no painel que rola).
- **Descrição (pedido do usuário, além da spec):** campo `description: string` (texto livre curto, aditivo, gravado por último e só quando não vazio; vazio/espaços vira ausente). Editado no painel e no painel lateral. O texto longo continua sendo a nota.
- **Projeto com ou sem nota (pedido do usuário, branch `projetos-como-notas`; muda a SPEC §12 "fonte da verdade" para projetos):**
  - Cada projeto tem os dados em um lugar só. **Sem nota:** linha no JSONL, como qualquer item. **Com nota:** frontmatter (`status`, `start`, `end`, `category`, `tags`, `description`, `depends_on`, `order`), e o título é o nome do arquivo. Atividades, reuniões e tarefas ficam sempre no JSONL.
  - Caminhos: criar no hub ou numa tabela (sem nota); "Criar nota" passa os dados para o YAML com o mesmo id (`moveProjectToNote`; a linha só sai depois da nota gravada); comando "Gerenciar esta nota como projeto" ou botão no cabeçalho liga a gestão numa nota existente. "Novo projeto" cria já com nota.
  - A marca na nota é `item_id` com prefixo `prj-`; pasta ou propriedades como `tipo` nunca ativam nada (o usuário tem muitos projetos antigos que não devem entrar). Se já houver projeto sem nota com o mesmo nome (sem contar acento e caixa), "Gerenciar" pergunta se é para vincular a ele ou criar outro. Ligar completa só as propriedades que faltam e acrescenta um bloco `items` se não houver.
  - `ItemIndex` junta notas e linhas; as views não sabem a origem. `Store` recebe `ProjectNotes` (implementação em `notes/project-notes.ts`). Edição grava só os campos que mudaram; falha desfaz em memória.
  - **Nota apagada (ou sem `item_id`):** o projeto vira projeto sem nota, com os mesmos itens. Se a nota voltar, reassume; vale o lado com `updated` mais recente. Apagada com o Obsidian fechado, o plugin não vê: os itens aparecem como órfãos em "Sem projeto".
  - **Projeto parado (`paused` ou `cancelled`) leva os itens junto nas views (pedido do usuário; substitui o antigo `archived`, removido):** os itens não mudam de status. No Quadro e no Calendário somem; nas demais views aparecem só quando o filtro de status inclui o status do projeto, e um filtro só de parados ("Pausados", "Cancelados") traz o projeto com tudo dentro, em qualquer view. Projeto `done` não esconde nada, para o que sobrou aberto ser notado. Com o próprio projeto como escopo (nota dele ou filtro Projeto), vale o status de cada item. Regra em `query` (`STOPPED`, `hideStopped`). Não há status "abortado": Cancelado cobre.
  - **"Excluir projeto e itens"** tem "Desfazer" no aviso; a nota fica no vault, sem `item_id`. Nenhuma tarefa é excluída sem pedido explícito.
  - Valor inválido no YAML fica como está, com ⚠ na linha; YAML quebrado mantém o último estado lido. `item_id` repetido (nota copiada): vale a nota mais antiga; ligar a gestão na cópia gera id novo. Trocar tarefa ⇄ projeto gera id novo (o prefixo importa) e reaponta filhos e dependências.
  - Projeto antigo com nota mas dados no JSONL continua funcionando (a linha tem precedência enquanto `note` não for nulo). "Passar projetos do JSONL para as notas" migra e deixa cópia do arquivo em `_data/`.
  - **Vincular/desvincular (pedido do usuário):** o ícone de nota, o menu e o painel lateral vinculam uma nota (nova ou existente ainda livre) ou a desvinculam. Ao vincular nota existente, ela não é renomeada: o projeto assume o nome dela; os campos preenchidos do projeto valem, os vazios não apagam o que a nota já tinha, e as tags se somam. Desvincular tira só o `item_id` e devolve os dados ao JSONL.
- **Hub em aba própria (pedido do usuário):** `views/hub.ts`, por ícone na barra lateral ou comando "Abrir hub de projetos". Reaproveita `ItemsBlock` com a configuração de `blocks/hub-config.ts`. Quatro visualizações (Tabela, Quadro, Agenda, Cronograma), **cada uma com os seus filtros** (Projeto, Tipo, Status), gravados em `data.json` (`hub`). A Tabela é a visão geral: projetos recolhidos e itens soltos. O que era aba "Sem projeto" é filtro.
  - Chave nova, que vale em qualquer bloco `items`: `unassigned: true` (só itens fora de projeto). A coluna `parent` mostra "Mover para…" em item sem pai.
- **Linha da tabela (pedido do usuário):** clicar no nome edita ali mesmo (`editTitle`: um campo que cresce com o texto; Tab/Shift+Tab mudam o recuo). Logo depois do texto, acompanhando o tamanho, dois ícones: o de nota (colorido abre; apagado cria ou, em projeto, escolhe entre criar e vincular) e a seta diagonal, que abre o item no painel lateral. O hub não tem coluna `note`; bloco que a pede mostra o ícone lá. No canto, dois ícones adicionam **dentro** do item, no fim ou no início (`draft.parent`/`draft.place`). O menu de ações fica no botão direito e no "⋯" do painel. Ícones discretos até passar o cursor. As colunas têm largura fixa (`WIDTH`, no `colgroup`), para nada se mexer ao abrir ou recolher; no cabeçalho do título, um botão expande ou recolhe tudo.
- **Seleção e ações em lote na tabela (pedido do usuário):** caixa no começo de cada linha (`state.selected`, só em memória; Shift marca o intervalo) e no cabeçalho, que marca tudo o que passa no filtro, inclusive o que está recolhido. Marcar um item não marca os de dentro. A barra no rodapé muda status, move ("Mover para…" só oferece lugares que servem para todos) e exclui, com "Desfazer". Arrastar uma linha marcada leva todas (`store.reorderMany`). O que sai do filtro sai da seleção.
- **Edição no painel lateral (pedido do usuário; substitui o modal rápido da SPEC):** `views/item-panel.ts`, um só painel na barra direita, reaproveitado; `editItem` em `ui/actions.ts`. Vale para tabela, calendário, Gantt e botão do cabeçalho da nota. Fica aberto ao recarregar e acompanha o item se o id mudar.
- **Posição ao criar:** `store.create({ place })`. `first` grava só o item novo, com `order` menor que o dos irmãos (pode ser zero ou negativo); renumerar mexeria no YAML dos projetos com nota. `last` renumera só se a ordem natural não o deixar por último.
- **"+ Adicionar" em todas as views (pedido do usuário; substitui a linha "+ Novo item" da SPEC §6.1, no hub e nas notas; `views/draft.ts`):** o botão abre uma linha (no quadro, um cartão na coluna, que nasce com aquele status) não gravada (`state.draft`) com nome e tipo. Padrão tarefa, ou o tipo do filtro/`new_type`; só oferece tipos válidos e visíveis ali (`creatableTypes`). Enter grava e deixa outra linha aberta; sair da linha grava o que tem nome; Esc descarta. O item nasce no primeiro status e na categoria do filtro. Na tabela há dois botões, à direita: o de baixo segue a ordem natural; o de cima (na barra de filtros do hub ou na linha das abas) põe no início.
- **Itens sem data no Gantt e no calendário (pedido do usuário; muda a SPEC §6.2):**
  - Gantt: aparecem na linha deles, em ordem de árvore (`show_undated` agora é `true` por padrão; `false` oculta e conta). Na linha sem período completo, clicar marca o dia e arrastar marca o período (`drawnDates`; quem só tem uma data parte dela). O eixo inclui hoje e completa a largura do painel. No hub, zoom de semana. As linhas não mudam de lugar ao ganhar data (`keepOrder`), até trocar de aba. Item com outros dentro tem seta de recolher, e o cabeçalho um botão para tudo, como na tabela; no hub abre tudo expandido. O eixo conta também o que está recolhido, para não se mexer. A alça à esquerda reordena e muda de pai como na tabela (mesmo `startRowDrag`, mesmo `order`); as posições partem do que está na tela (`siblingsAsSeen`).
  - Calendário: "N sem data" abre uma lista ao lado (`state.tray`; abre sozinha se nada tiver data). Arrastar dali para um dia grava início e fim naquele dia; depois estica pelas bordas. Clicar num dia abre o cartão de item novo já com a data (`draft.day`; reunião às 09:00–10:00).
- **Status `paused` e categoria (pedido do usuário, além da spec):** "Pausado" vale para todos os tipos; no Kanban a coluna só aparece se o bloco pedir ou houver item pausado. `category` é texto livre do projeto; coluna `category` na tabela e filtro `category:` no bloco, que traz o projeto e tudo dentro dele. **Fora do hub (pedido do usuário):** sem coluna nem filtro lá, e nunca é preenchida sozinha; edita-se no painel lateral do projeto ou no YAML.
- **Decisões de interface onde a spec é aberta:**
  - Tabela: clicar no nome edita; a seta diagonal abre o painel lateral; a nota abre pelo ícone ao lado dele (ou pela coluna `note`). Nas outras views o título é clicável.
  - Árvore e Gantt sempre listam em ordem de árvore, qualquer que seja o `sort`.
  - Kanban: a coluna `cancelled` aparece se estiver em `status` ou, quando o bloco não define `status`, se "Mostrar cancelados" estiver ligado.
  - Calendário: com `date_field: start`, item só com `end` aparece no `end`.
  - Painel do bloco `item`: botões "+ Atividade" (só em projeto) e "+ Tarefa" criam filho direto. "+ Adicionar" também oferece atividade quando a raiz do bloco é um projeto.
  - **Nota de projeto sem bloco `item` (pedido do usuário):** o template de projeto não traz o painel (a SPEC §7 manda todos começarem com ele); as 5 notas de projeto do vault perderam só esse trecho. Os campos do projeto abrem pelo botão "Editar projeto" no cabeçalho da aba (`view.addAction`, sincronizado em `layout-change`/`file-open`/`metadataCache.changed`/mudança do store), que abre o painel lateral; nele, projeto ganha "+ Atividade"/"+ Tarefa". Atividade, reunião e tarefa continuam com o painel.
  - Gantt: eixo = intervalo dos itens ± 3 dias; px/dia por zoom (dia 28, semana 10, mês 3,5).
  - Nota sumida: procura pelo `item_id` no frontmatter e corrige `note`; se não achar, `note` vira `null` e o item volta a "sem nota". "Ir para item…" num item sem nota oferece criar.
- **Versionamento do vault:** versionar só o que for necessário para reproduzir (nada, a princípio — o seed gera tudo). `Vault/` inteiro no `.gitignore`, exceto se decidirmos o contrário.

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
Armadilhas do smoke (verificadas):

- `dev:screenshot` devolve frame velho com a janela em segundo plano: rodar antes `dev:cdp method=Emulation.setFocusEmulationEnabled params='{"enabled":true}'`.
- macOS usa menus nativos: `Menu` não aparece no DOM. Para clicar em itens de menu no teste, `app.vault.setConfig('nativeMenus', false)` e depois remover a chave.
- Live Preview só monta os blocos visíveis: rolar o editor (`editor.scrollIntoView`) antes de procurar um bloco mais abaixo.
- Comandos `editorCallback` não agem com a nota em modo leitura.
- Nota em modo leitura tem duas cópias do bloco (a do editor fica escondida, com `getBoundingClientRect` zerado): procurar dentro de `.markdown-preview-view`.
- Arrastar no Gantt precisa de mouse real: `dev:cdp method=Input.dispatchMouseEvent` (eventos sintéticos não aceitam `setPointerCapture`). O ponto precisa estar na área visível do `.wi-gantt` (rolar antes).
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

## Regras de arquitetura (cravadas pela spec)

- **`model/` e `store/` não importam `obsidian`.** Módulos puros, testáveis com vitest. Disco só via interface `Storage` (`list`, `read`, `write`, `stat`, `exists`, `rename`), com uma implementação sobre `app.vault.adapter` e outra em memória/`fs` para testes.
- **Zero dependências de runtime.** Tabela, Kanban, calendário e Gantt feitos à mão (DOM/CSS/SVG). Dev deps livres.
- **Mobile:** `isDesktopOnly: false`. Nada de `fs`, `path`, `process`, `require('electron')` no código de produção.
- **CSS:** só variáveis do tema do Obsidian; toda classe com prefixo `wi-`.
- **"Verifique" na spec = verificar na API real do Obsidian** (`obsidian.d.ts` em `node_modules/obsidian`, ou teste no vault). Não inventar método.
- **Fora do escopo (SPEC §2) é fora do escopo.** Mas nenhuma decisão pode impedir o que está em SPEC §12 (espelho no frontmatter, Google Calendar via `event_id`, projeção para planilha). Mudanças no esquema só aditivas.

### Dados (resumo — detalhes em SPEC §3 e §4)

- Ordem de chaves fixa ao serializar; chaves desconhecidas preservadas, depois das conhecidas, na ordem original. `event_id` sempre preservado.
- `path` nunca é armazenado; é calculado.
- Ordem das linhas não tem significado (filho pode vir antes do pai). Id repetido: vale o maior `updated`. Linha inválida: ignorar com `console.warn`.
- Edição atualiza a linha **no lugar**; item novo vai ao **fim**. Diff mínimo é critério de aceite.
- Escrita por fila serial + debounce ~300 ms + flush no `onunload`.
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

## Marcos

Implementar na ordem de SPEC §10 (M0 → M6). Cada marco: testes passando, **smoke no Obsidian real** e um commit. Parar e relatar ao fim de cada marco.

Os números de aceite (21 itens em aberto no projeto de pesquisa, Kanban 6/7/2/21, subtree 61/26/17/11 etc.) viram asserções literais nos testes.

### Checkpoint de runtime é obrigatório

Testes vitest validam `model/` e `store/`. Não validam blocos, views, Live Preview, foco, `vault.on('rename')` nem `adapter`. A partir do M2, todo marco só fecha depois de abrir `Vault/` no Obsidian e rodar os cenários de aceite daquele marco. Relatar o que foi testado em runtime e o que não foi — "N testes verdes" não é critério de pronto.

---

## Convenções

- TypeScript strict. Sem `any` que dê para tipar; sem `as` escondendo shape errado.
- Commits: `~/.claude/scripts/commit.sh "mensagem"` (nunca `git commit` direto). Conventional commits em português (`feat:`, `fix:`, `chore:`, `test:`, `docs:`, `refactor:`), sem emoji.
- Textos de interface em português ("+ Adicionar", "Mover para…", "Recarregar dados").
- Não criar docs avulsos em `docs/`. Decisões novas que desviem da spec entram em §Desvios da spec deste arquivo.

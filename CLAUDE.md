# Work Items — plugin Obsidian

Plugin (`id: work-items`) de gestão de projetos: projetos, atividades, reuniões e tarefas em `items.jsonl`, na pasta do plugin (`.obsidian/plugins/work-items/`), com views editáveis (início, tabela, quadro, árvore, calendário, Gantt) nos blocos `items` e `item` e num hub. Guia de uso e chaves dos blocos: `COMO-USAR.md`. Apresentação: `README.md`. Requisitos, modelo de dados e arquitetura para quem vai ler o código: `REQUISITOS.md`. O que cada tela faz, sem design nem plataforma, para implementar em outro lugar: `INTERACOES.md`.

**Não há dados reais neste projeto.** Vault, amostras e notas existem só para testar o plugin. Não tratar o conteúdo deles como pessoal ou sensível, nem levantar isso como preocupação (privacidade, backup dos dados, repositório público). Pode rodar o seed e alterar os dados do vault à vontade.

## Comandos

- `npm run dev`: build em watch, direto em `Vault/.obsidian/plugins/work-items/`; o `hot-reload` recarrega o plugin.
- `npm run build`: checagem de tipos e build de produção.
- `npm test`: vitest, com `samples/items.jsonl` (120 itens) como fixture.
- `npm run smoke [-- texto]`: views no Obsidian real; com um texto, só os cenários que o têm no nome (os do hub dependem uns dos outros). Logo depois do build, esperar o hot-reload. Precisa do app aberto em `Vault/` e do build feito. Usa `Vault/_smoke/`, que apaga no fim.
- `npm run stress [-- 500 2000 5000]`: tempo de cada view com bases grandes e 12 subníveis. Usa `Vault/_stress/`, que apaga no fim.
- `npm run gif [-- painel semana]`: regrava os GIFs do README (`docs/*.gif`, um por caso de uso) no Obsidian real, com a janela inteira; com nomes, só esses, em cerca de 30 s cada. Usa `Vault/_gif/`, que apaga no fim. Os roteiros estão em `scenes`, em `scripts/gif.mjs`; mudou a aparência do que um mostra, regravar.
- `npm run seed`: põe no vault (fora do git) os dados de demonstração de `scripts/demo.mjs`, com datas em torno de hoje. Sobrescreve o que gera, inclusive o `items.jsonl` em uso, e não apaga o resto.

## Verificação

Antes de dar uma mudança por pronta: `npm test`, `npm run build` e `npm run smoke`.

- Interação nova de view ganha cenário em `scripts/smoke.mjs`.
- Mudou o store ou as notas de projeto: `SEEDS=6000 npx vitest run tests/projects.test.ts`.
- O que nada disso cobre (menus, toque, celular, aparência) é testado à mão ou relatado como não testado.
- Mudou o desenho de uma view: comparar `npm run stress` antes e depois.
- Mudou o que o usuário vê: atualizar o `COMO-USAR.md` no mesmo commit.
- Mudou o que um gesto faz ou o que uma tela mostra: atualizar a regra no `INTERACOES.md`, sem falar de aparência nem de Obsidian. Os códigos (`T4`) não mudam nem são reaproveitados.
- Mudou campo do item, requisito, versão mínima ou uso de API interna: atualizar o `REQUISITOS.md`.

## Arquitetura

- `model/` e `store/` não importam `obsidian`. Disco só via `Storage`; notas de projeto só via `ProjectNotes`.
- Zero dependências de runtime. Views feitas à mão (DOM, CSS, SVG).
- Funciona no celular: nada de `fs`, `path`, `process` ou `electron` em `src/`.
- CSS só com variáveis do tema; classes com prefixo `wi-`.
- Conferir a API em `node_modules/obsidian/obsidian.d.ts` ou no app. Não inventar método.
- Sem estado de sessão em module scope: o módulo sobrevive ao hot-reload.
- TypeScript strict, sem `any` evitável nem `as` que esconda shape errado. Interface em português.

## Dados

- O `items.jsonl` fica na pasta do plugin e o usuário não o vê: sem opção de pasta nem menção ao arquivo na interface. Limites conhecidos: desinstalar o plugin apaga os dados, e o Obsidian Sync não os leva.
- **Gravar nunca descarta o que está no disco:** só por `Storage.process`, que mescla o que mudou por fora (`store/merge.ts`).
- Diff mínimo: editar muda a linha no lugar, item novo vai para o fim. A ordem das linhas não tem significado.
- Desfazer (`store/history.ts`): toda mutação pública do store passa por `record`; o que muda no mesmo instante, ou em `together`, é um passo só. Volta campo a campo, sem passar por cima do que mudou depois. `note` fica de fora. As teclas estão em `ui/undo.ts`, e a tabela do Bases usa o mesmo histórico.
- Esquema só cresce. Chaves desconhecidas, `event_id` (reservado para o Google Calendar) e linhas inválidas são preservados.
- Tags não fazem parte do modelo.
- Mudança externa: comparar `mtime` no foco e a cada 5 s. `vault.on('modify')` não é confiável para `.jsonl`.
- `YYYY-MM-DD` é data local: nunca `new Date("YYYY-MM-DD")`. Testes de domínio injetam a data (`2026-12-18`).
- Dado incoerente (pai ausente, ciclo) aparece com ⚠; nunca some.

## Decisões de produto

- Item é um registro leve; só vira nota quando o usuário pede.
- Os dados de um projeto ficam num lugar só: linha no JSONL (sem nota) ou frontmatter (com nota, título = nome do arquivo). Atividades, reuniões e tarefas ficam sempre no JSONL.
- O que marca uma nota como projeto é `item_id` com prefixo `prj-`. Pasta ou propriedades como `tipo` nunca ativam nada.
- Projeto cuja nota some continua existindo, sem nota. Excluir projeto não apaga a nota. Nenhuma tarefa é excluída sem pedido.
- Projeto pausado ou cancelado leva os itens junto nas views, sem mudar o status deles. Projeto feito não esconde nada.
- Status: os seis de fábrica são chaves (`todo`…); os criados pelo usuário são o próprio nome, gravado no item, e a lista fica em `settings.statuses` (`plugin.statuses()`). Cor e se contam como feito ficam em `settings.statusLooks` (`plugin.statusLook`). Quem responde se está em aberto ou feito é o índice (`index.isOpen`, `index.isDone`): nunca comparar com `"done"` para isso. Classe de cor: `own` mais `wi-own-<cor>` (`statusKey`). A janela é `ui/statuses.ts`. No JSONL, um desconhecido é aceito; no frontmatter vira aviso, porque a nota pode ter um `status` dela.
- Status não se propaga, nem por hierarquia nem por dependência.
- Arrastar e Tab convertem atividade em tarefa quando o lugar exige; "Mover para…" é estrito.
- Data de projeto e atividade é a que o usuário põe. O planejado (`model/plan.ts`) é calculado das tarefas e reuniões de dentro, aparece ao lado e nunca é gravado nem preenche a data.
- Cor das barras (`barColor` em `views/shared.ts`): status, ou projeto com `color_by: project`, em teste. A cor é do projeto (`color`, opcional); vermelho não entra, porque marca o que passa do prazo.
- Horário de tarefa (`slots`) é tempo reservado, separado do prazo: nunca muda `start` nem `end`. Sem nenhum dos dois, os dias do horário (`slotDays`) aparecem no Cronograma e entram no planejado e na folga de quem a contém; nada é gravado. Só tarefa mostra; outros tipos guardam, e o projeto com nota os leva no frontmatter, como textos `início/fim`. O horário inválido no arquivo é preservado (`extra.slots`).
- O Ano conta prazos e reuniões do dia, nunca o período inteiro, que pintaria tudo.
- Categoria não aparece no hub e nunca é preenchida sozinha.
- O painel lateral sem item é a tela inicial (`views/item-home.ts`): projetos e itens sem projeto. Todo caminho no painel começa nela.
- No painel, todo item tem as visualizações do hub embaixo dos campos, só com o que está dentro dele; no projeto, com a linha dele (em teste; a versão com a aba Detalhes no lugar dos campos é o commit `58f77e0`). A configuração é própria, uma para todos os itens (`hubBase.panelConfig`), e a última aba usada fica em `hubBase.panel`; mudar status mexe nas duas configurações (`editHub`).
- A página de um item é a `ItemPage` (`views/item-page.ts`), no painel e no espaço do hub (`HubView.openItem`). `settings.itemPages` diz onde abre o item clicado no hub, em teste: manter os dois até o usuário decidir; ele prefere o hub, e novidades da página são feitas lá. Todo clique passa por `editItem`; `openSide` é só o painel.
- Com `itemPages: "hub"`, o painel navega (`navigator` em `item-page.ts`): tela inicial → árvore do projeto (`project` no estado do painel, sem item) → o item abre no hub (`openInHub`), e o painel não sai do lugar. O botão da árvore fica só na página de projeto do hub.
- Explorador (`views/explorer.ts`, barra da esquerda), em teste: só nomes, com as classes `nav-*` do explorador nativo; datas, andamento e atrasos ficam na direita. Abre sempre no hub, qualquer que seja `itemPages`. Quem acompanha o item aberto no hub usa `plugin.followHub`. Arrastar e selecionar seguem o explorador nativo (`app.dragManager`, interno, dá a etiqueta do cursor); durante o arraste nada se redesenha, só `openHere`.
- Botões da página do item no hub ficam no cabeçalho da aba (`addAction` e `onPaneMenu` do `HubView`); os da página só aparecem com o cabeçalho escondido, como o caminho.
- No hub, Propriedades, Notas e Visualizações se recolhem do mesmo jeito (`foldHead` e `folds`), valendo para todos os itens. É diferente do ×, que esconde as visualizações de um item. Os três títulos ficam na coluna do texto; o conteúdo das visualizações vai até a margem da aba, `--file-margins`.
- No hub, item sem nada dentro abre só como nota, sem as visualizações (`viewsShown` na `ItemPage`): a escolha do usuário vale por item, no aparelho; sem ela, aparecem quando há algo dentro. Os avisos do cronograma no hub são a última propriedade, **Avisos** (`noticesProperty`), só de leitura e só quando há algum; não ficam em nenhum outro lugar da página. No painel, no callout.
- Propriedades (`propertyRow` em `ui/fields.ts`) usam a estrutura e as classes das notas (`metadata-*`, `multi-select-*`, `inline-title`), para seguir o tema: não recriar o desenho. A data é o campo nativo (`ui/native-date.ts`, interno), com o nosso de reserva. No bloco `item`, dentro de uma nota, não usar `metadata-container`: a opção de esconder propriedades o esconderia.
- A largura do painel é dele (`ui/panel-width.ts`), guardada no aparelho; as outras abas da barra lateral voltam à delas.
- Editar é no painel lateral ou no próprio lugar, não em modal. Criar também é no lugar, menos no Início e nos modos Ano e Lista do calendário, que abrem uma janela (`ui/new-item.ts`).
- Fora do escopo: sincronização própria, recorrência, anexos, multiusuário.

## Blocos

- Célula própria da tabela só se refaz quando o conteúdo muda: o Bases redesenha tudo ao apertar o botão do mouse, e o elemento trocado perde o clique. O clique sintético não pega isso; o smoke usa `sendInputEvent`.
- Todo listener e timer sai no `onunload` do `MarkdownRenderChild`: o Live Preview monta e desmonta blocos várias vezes.
- Não redesenhar com campo focado nem durante arraste (`.wi-drag-active`); a atualização pendente entra no `focusout`. Tirar o campo do DOM no `blur` impede o `focusout` de chegar ao bloco.
- O conteúdo de linhas e cartões só é criado perto da tela (`views/lazy.ts`). A linha existe sempre, mas pode estar vazia: não procurar nada dentro dela fora do preenchimento.
- Ordem, filtros e larguras do cabeçalho da tabela ficam em `data.json` por bloco, nunca no YAML da nota. `ctx.rows` são as linhas já filtradas; pais fora do filtro entram como contexto (`arrangeRows`).
- Barra marcada (`views/mark.ts`) é a que tem o foco: o contorno só existe enquanto Delete vale para ela. O redesenho devolve o foco por `data-wi-key`.
- Campo de data só pelo `ui/date-input.ts`: o navegador dispara `change` a cada tecla, com o ano pela metade.
- `done_at`: quando o item virou Feito, gravado pelo store ao mudar o status. Só ordena a coluna Feito do Quadro (`doneOrder`); nunca muda `end`.
- Posição no Quadro: `board_order`, separada de `order` (que só compara irmãos). Regras em `model/board.ts` (`boardOrder`, `placeOnBoard`), que grava o mínimo: solto onde a data já o poria, o item fica sem posição.
- Posição na tela do Gantt (`ganttOrder`): só cresce, nunca se renumera (`rememberOrder`). Desfeito um arraste, o item fica sem posição manual, e é ela que diz onde ele estava.
- Leitura do cronograma no painel: regras em `model/insights.ts`; situação nova que o Gantt mostrar ganha uma frase lá.
- Menu de contexto só por `newMenu` (`ui/menu.ts`): o Electron guarda os nativos depois de fechados, e a ação de cada opção seguraria a tela inteira na memória. Para achar vazamento: `dev:cdp method=Performance.getMetrics` (Nodes) depois de `HeapProfiler.collectGarbage`; os elementos não podem crescer de uma rodada do smoke para outra.
- Bloco escondido não se redesenha; atualiza ao aparecer.
- A descrição usa o editor interno do Obsidian (`ui/markdown-editor.ts`, API não pública); se ele faltar, volta ao campo de texto. O que precisa ser desmontado a cada redesenho entra em `this.drawing`.
- Erro de configuração vira mensagem dentro do bloco, nunca exceção.

## Bases (experimental, `src/bases/`)

- **O hub oficial é `src/bases/hub.ts`**: a tela da base de itens (`HubScreen`, em `hub-screen.ts`, que o painel de um projeto também monta) numa aba sem arquivo, com a configuração em `data.json` (`hubBase`). As telas montadas ficam em `plugin.hubScreens`: mudou a configuração, as do mesmo lugar (hub ou painel) a releem. Usa uma aba nativa que nunca é aberta (`borrowBaseTab`). O plugin tem que funcionar com o Bases desligado: aí entra o `OfflineHub` (`hub-offline.ts`), com a mesma aparência e os mesmos desenhos (`drawBoard`); tabela e botões da barra viram aviso com "Ligar o Bases", e `onBasesToggle` troca na hora. `offline.ts` só entende filtros simples. As visualizações fixas do hub (`hubBase`) levam `fixed: true` na configuração, e `pinFixedViews` as separa das criadas pelo usuário no seletor. `hubViews` nas configurações escolhe entre o seletor e as abas (`hub-tabs.ts`), em teste: manter os dois até o usuário decidir. O anterior é o "Hub antigo" (`src/views/old-hub.ts`, tipo `work-items-hub`). Ele e as demais opções ficam até o usuário pedir para tirar, uma a uma.
- Isolado: blocos `items`, hub antigo e store não dependem dele. A tabela herda da nativa, sem alterar as outras bases.
- Usa API interna. Tudo o que é interno fica em `internals.ts`; se algo sumir num update, `missingInTable` e `missingInController` acusam e a view mostra um aviso.
- Aparência é a do Bases: usar editores, menus e classes nativos. `bases.css` só tem o que o Bases não tem.
- Toda gravação de célula passa pelo `processFrontMatter` trocado em `itemsApp`, que leva ao store; assim colar, limpar e desfazer nativos funcionam.
- `source.ts` põe os itens no lugar dos arquivos, para todas as visualizações. Início, quadro e calendário (`boards.ts`) usam os desenhos de `views/`: mudar lá muda nos dois. O Gantt é a própria tabela (`itemsTableClass` com `timeline`) mais o painel de datas (`timeline.ts`), que usa barras, setas e eixo de `views/gantt.ts`; `renderGantt` inteiro só vale nos blocos e no hub sem o Bases. As alturas do painel vêm da tabela desenhada, nunca de conta própria. Com a tabela escondida (`show_table: false`) ela continua montada, escondida atrás das datas (`wi-rail`): é ela que diz quais linhas estão à vista.
- Base de itens é a que tem alguma visualização nossa. Só ela oferece as nossas, e só as nossas (`offerOnlyOurViews`); nas de notas elas não aparecem (`hideFromOtherBases`). O Bases reaproveita controlador e contêiner ao trocar de base na mesma aba: desfazer tudo ao sair.
- Filtro, ordem e colunas leem as propriedades e os valores das notas do vault; `offerItemProperties` troca pelos dos itens enquanto a visualização é nossa. Campo novo entra em `FIELD_TYPES` (`fields.ts`) e em `PROPERTIES` (`templates.ts`).
- Recorte do hub (`scope.ts`, botões em `hub-scope.ts`): projeto em `hubBase.project`, para todas as visualizações; tipos na chave `types` de cada uma, escolhidos no popover da contagem nativa (`extendResults`). Sem a chave, vale o padrão: tudo, menos no calendário e no Quadro, que começam com reuniões e tarefas (`hiddenTypes`). O hub o entrega por `controller.hubScope`, e o `source.ts` o soma ao filtro. Fora do hub não existe.
- Modos do calendário (`mode`): o cabeçalho e o mês estão em `views/calendar.ts`; horas, ano e lista em `calendar-time.ts`, `calendar-year.ts` e `calendar-list.ts`. A faixa "dia todo" é a mesma semana do mês (`drawWeek`), com quantos dias forem. O modo escolhido fica na configuração da visualização (base e hub) ou no `data.json` (blocos). A sobreposição (`model/timegrid.ts`) conta com a altura mínima do bloco no CSS.
- Calendário numa aba própria é contínuo, no mês (`endless` em `views/calendar.ts`): cada semana tem lugar fixo numa página de cem anos, e só existem as que estão perto da tela. Os períodos dos itens são calculados uma vez por desenho, nunca por semana. Nas notas continua um mês por vez, para não prender a rolagem da página.
- Botão da barra sem efeito numa visualização fica inativo, não some (`inert` em `BOARDS`).
- Quadro (`COLUMNS_TYPE`, `views/columns.ts`; substituiu o antigo no hub e nas bases, e `withOneBoard` converte o hub já salvo). O dos blocos `items` e do hub antigo é outro, `views/kanban.ts`, só por status. O Group nativo escolhe as **colunas** (`groupBy` e `groupOrder`), e as faixas são uma parte nossa no mesmo menu (`lanes`, `extendGroupMenu`). Os dois eixos nunca têm a mesma propriedade: escolher nas colunas a das faixas troca os dois de lugar. `bases/columns.ts` monta colunas e faixas, `model/board.ts` diz o que soltar muda, `views/columns.ts` desenha. Trocar a propriedade em ordem manual esvazia o `groupOrder`: `followColumns` marca todas, e nunca grava só por abrir a base. Coluna vazia se recolhe sozinha (`foldEmpty`), sem gravar: as abertas à mão ficam em `state.openColumns`, que zera ao mudar de item; `folded`, na configuração, é só o que o usuário recolheu, e soltar um item na coluna a tira dali. Colunas e faixas só por projeto, tipo e status (`AXES`): poucos valores, e soltar muda o item. Fixa nova no hub chega às configurações já salvas por `withNewFixed`.
- Trocar de visualização é pelo seletor nativo do Bases; `last-view.ts` só lembra a última usada dentro de cada nota.
- Método de uma view nossa não pode ter nome da classe `View` (`open`, `close`…): o TypeScript não acusa, porque são internos.
- As linhas têm um `TFile` que só existe em memória: nunca passá-lo para o vault.

## Inspecionar o app: CLI `obsidian`

Sempre com `vault=Vault`: `eval code="<expr>"`, `dev:errors`, `dev:console level=warn`, `dev:screenshot path=<arquivo>`, `open path=…`, `command id=work-items:<id>`, `plugin:reload id=work-items`.

- `eval` recebe uma expressão: para `await`, IIFE async com `try/catch` (promise rejeitada pode não responder).
- O processo às vezes responde e não encerra: usar timeout.
- Screenshot com a janela em segundo plano sai velho: antes, `dev:cdp method=Emulation.setFocusEmulationEnabled params='{"enabled":true}'`.
- Menus são nativos, fora do DOM: `app.vault.setConfig('nativeMenus', false)` durante o teste, e depois remover a chave.
- Em modo leitura há duas cópias do bloco: procurar em `.markdown-preview-view`. O Live Preview só monta o que está visível.
- Mouse real via `dev:cdp` disputa o ponteiro com o usuário; preferir eventos sintéticos, como no smoke.
- Plugin recém-instalado: `app.plugins.loadManifests()` e `enablePluginAndSave('work-items')`.

## Commits

`~/.claude/scripts/commit.sh "mensagem"`, conventional commits em português, sem emoji.

## Em aberto

- **Início** em teste (contagem por status e projetos por urgência): o usuário ainda vai dizer o que fica.
- **Trocar o nome "Work Items".** Os repositórios já são `mosx-project-manager-obsidian` (este) e `mosx-project-manager-gdrive` (app do Google, em `~/Desktop/Work Items Drive`); o nome que aparece para o usuário ainda não foi definido. Falta trocar:
  - Plugin: `id` e `name` no `manifest.json`, código, scripts, `COMO-USAR.md`, `README.md` e este arquivo. Mudar o `id` muda a pasta do plugin, os comandos e o tipo das visualizações nas bases já criadas.
  - App do Google: título da página, código, e a pasta e a planilha no Drive. As que já existem são achadas pelo ID guardado: mudar o nome no código só vale para instalações novas.
  - Pastas dos dois projetos no Desktop.
- **README** do app do Google.

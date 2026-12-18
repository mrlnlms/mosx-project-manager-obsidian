# Work Items — plugin Obsidian (MVP)

Especificação para implementação. Nome provisório do plugin: **Work Items** (`id: work-items`).

Arquivos que acompanham este documento, para copiar em `samples/` do repositório:

- `items.jsonl` (120 itens)

Tratar esse arquivo como **fixture oficial**: os testes e o vault de desenvolvimento partem dele.

---

## 0. Como trabalhar

1. Leia o documento inteiro antes de escrever código.
2. Implemente **por marcos** (seção 10), na ordem. Cada marco termina com testes passando e um commit.
3. Lógica de domínio e de armazenamento **não importa `obsidian`**. Fica em módulos puros, testáveis com vitest, e acessa o disco por uma interface `Storage` (seção 8).
4. Sem dependências de runtime. Tabela, Kanban, calendário e Gantt são feitos à mão com DOM e CSS (ou SVG). Dependências de desenvolvimento são livres.
5. Onde este documento diz "verifique", confirme na API real do Obsidian antes de assumir. Não invente métodos.
6. Fora do escopo (seção 2) é fora do escopo. Não antecipe.

---

## 1. Contexto e objetivo

O autor usava no Notion um sistema de gestão de projetos que parou de usar. O que funcionava:

- Um banco de itens (tarefas e reuniões) e um banco de projetos. Projetos podiam ter "atividades" intermediárias, ou não.
- A página de cada projeto trazia, dentro do próprio conteúdo, uma **view embutida e editável** (tabela, Kanban, calendário, Gantt) filtrada para aquele projeto. Criar uma tarefa era digitar o nome numa linha. Datas e o resto vinham depois.
- Itens geravam itens: uma reunião gera tarefas, uma tarefa gera subtarefas ou outra reunião, sem limite de profundidade.
- Um campo calculado mostrava o caminho do item: `Projeto / Reunião 1 / Task 2 / Task 3`.
- Qualquer item podia ganhar uma **nota** (página com texto livre).

Objetivo do MVP: reproduzir essa experiência dentro do Obsidian, **só com um plugin**, offline, com os dados num único arquivo `.jsonl` dentro do vault.

Princípio central: **um item é um registro leve por padrão** (uma linha de JSON) **e só vira nota quando o usuário pede.** Isso evita centenas de arquivos quase vazios.

---

## 2. Escopo

### Dentro do MVP

- Armazenamento em **um único arquivo JSONL** no vault, carregado inteiro em memória.
- Blocos de código `items` (view embutida) e `item` (painel de propriedades de uma nota).
- Views: **tabela** (editável), **Kanban**, **árvore**, **calendário** (mês), **Gantt**.
- Criar, editar, mover (trocar o pai), excluir (soft delete) itens.
- Promover um item a nota, abrir a nota, comandos e configurações.
- Geração do vault de desenvolvimento a partir das amostras.

### Fora do MVP (não implementar, mas não bloquear)

- Integração com Google Calendar (o campo `event_id` existe e fica `null`).
- Exportação para Google Sheets.
- Espelhar campos no frontmatter das notas (decisão registrada na seção 12).
- Arrastar barras do Gantt, ordenação manual de cards, recorrência, anexos, desfazer/refazer, multiusuário.
- Sincronização de qualquer tipo.

---

## 3. Modelo de dados

Um item é um objeto JSON com estes campos, **nesta ordem de chaves** ao serializar:

| Campo | Tipo | Regra |
|---|---|---|
| `id` | string | Único, imutável. Ver geração de ids na seção 4. |
| `type` | `"project"` \| `"activity"` \| `"meeting"` \| `"task"` | |
| `parent_id` | string \| null | Ver regras de hierarquia abaixo. |
| `title` | string | Não vazio. Sem exigência de unicidade. |
| `status` | `"todo"` \| `"doing"` \| `"blocked"` \| `"done"` \| `"cancelled"` | Um único enum para todos os tipos. Em reunião, `todo` = agendada. |
| `start` | string \| null | Data `YYYY-MM-DD` (project, activity, task) ou data e hora `YYYY-MM-DDTHH:mm` (meeting). Horário local, sem fuso. |
| `end` | string \| null | Mesmo formato de `start`. Em tarefa, funciona como prazo. |
| `tags` | string[] | Pode ser vazio. Sem `#`. |
| `note` | string \| null | Caminho da nota no vault, ou `null`. |
| `event_id` | string \| null | Reservado (calendário externo). Sempre `null` no MVP, mas **preservar**. |
| `created` | string | `YYYY-MM-DDTHH:mm:ss`, horário local. |
| `updated` | string | Idem. Atualizado em toda edição. |
| `deleted` | boolean | Soft delete. |

Regras:

- **Hierarquia:**
  - `project`: `parent_id` é sempre `null`.
  - `activity`: o pai é sempre um `project`.
  - `task` e `meeting`: o pai pode ser qualquer tipo, ou `null` (item solto, "caixa de entrada").
  - Profundidade ilimitada. Ciclos são proibidos (validar ao mover).
- **Datas:**
  - Reunião exige `start` e `end` com hora. Os demais tipos usam só data.
  - `start <= end` quando ambos existem.
  - Item pode ter só `end` (prazo, aparece como marco), só `start`, ou nenhuma data.
- **Campos desconhecidos:** ao reescrever uma linha, preservar chaves que o plugin não conhece (compatibilidade futura). Ao serializar, as chaves conhecidas vão na ordem da tabela, as desconhecidas depois, na ordem original.
- **O caminho (`path`) não é armazenado.** É calculado sempre: títulos do projeto até o item, unidos por `" / "`. Exemplo real da amostra:

  `Pesquisa de usabilidade — App de pagamentos / Campo — sessões / Conduzir sessões de usabilidade / Sessão P03 / Revisar gravação P03 / Cortar clipes de dificuldade`

  Item sem pai: o caminho é só o título. Pai ausente (órfão): tratar como raiz e mostrar um aviso discreto na linha.

---

## 4. Armazenamento

### Arquivo

- Pasta de dados (configurável, padrão `_data`) na raiz do vault, com **um único arquivo**: `_data/items.jsonl`.
- **Não há divisão por ano nem por projeto.** Separar por ano era uma limitação do Notion, que não unia bases. Aqui o ano é só uma propriedade derivada das datas, e recortar por período é papel das views.
- Itens novos entram no fim do arquivo. Editar atualiza a linha no lugar, então a ordem das linhas se mantém e os diffs (no Git, por exemplo) ficam pequenos.
- A ordem das linhas **não tem significado**: o carregamento não pode assumir que o pai vem antes do filho. A amostra, por acaso, está em ordem de pai antes de filho.

### Formato

- UTF-8, um objeto JSON por linha, sem vírgula entre linhas, sem linha em branco no meio. Ao ler, tolerar linhas em branco e ignorar linha inválida com aviso no console, sem derrubar o carregamento.
- Escrita: serializar com `JSON.stringify` sem espaços extras, terminar o arquivo com `\n`.

### Leitura

- Ao iniciar, ler `_data/items.jsonl` inteiro. Se não existir, criar vazio (e a pasta, se preciso).
- Se o mesmo `id` aparecer em mais de uma linha (edição externa, merge de sincronização), vale a linha de maior `updated`.
- Construir índices: `byId`, `childrenByParent` (ordenado por `start`, depois `created`), e cache de `path`, invalidado a cada mudança.
- Itens com `deleted: true` ficam fora de todas as views e consultas.

### Escrita

- Toda mutação vai por uma **fila serial** (uma escrita por vez, encadeando promessas).
- Mutação = atualizar a linha no lugar (mesma posição no arquivo) ou acrescentar ao fim (item novo). Em seguida, reescrever o arquivo inteiro.
- Debounce de escrita de uns 300 ms para edições em sequência. Garantir flush ao descarregar o plugin.
- Se possível, escrever num arquivo temporário e renomear (atômico). Se a API de adapter não permitir de forma segura, escrever direto.

### Ids novos

`<prefixo>-<slug do título, até 28 caracteres>-<4 caracteres aleatórios em base36>`, com prefixos `prj`, `act`, `mtg`, `tsk`. Slug: sem acento, minúsculo, só `a-z0-9` e hífen. O id não muda se o título mudar. (Os ids da amostra não têm o sufixo aleatório, e isso é aceito: o formato só vale para ids novos.)

### Mudanças externas

O arquivo pode ser alterado fora do plugin (sincronização, edição manual, script).

- **Não dependa de `vault.on('modify')` para `.jsonl`.** O índice do vault pode ignorar extensões desconhecidas (há uma opção "Detect all file extensions" nas configurações do Obsidian, mas não se pode contar com ela). Verifique o comportamento real.
- Em vez disso: guardar o `mtime` do arquivo (via `adapter.stat`), comparar quando a janela ganha foco, e a cada ~5 s enquanto houver alguma view montada e a aba visível. Se mudou e não foi uma escrita nossa, recarregar e notificar as views.
- Comando "Recarregar dados" força a recarga.
- Como é um arquivo só, duas máquinas editando ao mesmo tempo podem gerar conflito de sincronização. Por isso o formato é uma linha por registro (merge por linha é viável), e por isso vale a regra do maior `updated` em ids repetidos. Não tentar resolver conflitos além disso no MVP.

---

## 5. Regras de domínio (módulo puro `model/`)

- `subtree(id, { includeSelf })`: descendentes em ordem de árvore (profundidade primeiro, filhos por `start` e depois `created`).
- `pathOf(id)`: string e também array de ancestrais.
- `canMove(id, newParentId)`: aplica as regras de hierarquia da seção 3 e impede ciclos.
- `deleteSubtree(id)`: marca `deleted: true` no item e em todos os descendentes (uma só escrita). A interface sempre confirma antes. Notas ligadas **não são apagadas** (o usuário é avisado de que elas ficam).
- Mudança de status não propaga automaticamente para filhos ou pais no MVP.
- `query(config)`: aplica `scope`, `types`, `status`, `tags`, `depth`, `sort` e devolve a lista de itens (ver seção 6).

---

## 6. Interface

### 6.1 Bloco `items` (view embutida)

Registrar com `registerMarkdownCodeBlockProcessor("items", ...)`. O conteúdo é YAML, lido com `parseYaml` do Obsidian. Deve funcionar em modo de leitura e em Live Preview. Cada bloco renderizado usa um `MarkdownRenderChild` para limpar listeners ao ser descarregado. Cada bloco assina as mudanças do store e re-renderiza (com debounce de ~50 ms). **Não re-renderizar enquanto um campo dentro do bloco estiver com foco**: aplicar a atualização depois do blur.

````yaml
view: table            # table | kanban | tree | calendar | gantt   (padrão: table)
scope: this            # this | all | <id>
include_self: false    # só vale para scope this ou <id>
types: [task, meeting] # filtra por tipo (padrão: todos)
status: [todo, doing]  # filtra por status (padrão: todos, exceto cancelled)
tags: []               # item precisa ter pelo menos uma
depth: 0               # profundidade relativa máxima; 0 = ilimitada
sort: tree             # tree | start | end | title | created | updated
columns: [title, status, start, end, path]   # só tabela
new_type: task         # tipo criado pela linha "+ Novo item"
zoom: week             # só gantt: day | week | month
show_undated: false    # só gantt
date_field: end        # só calendário: start | end | span (ver 6.2)
````

Significado de `scope`:

- `this`: a subárvore do item cujo id está no frontmatter `item_id` da nota onde o bloco está. Se a nota não tiver `item_id`, mostrar uma mensagem clara dentro do bloco.
- `all`: a base inteira.
- `<id>`: a subárvore de um item específico.

Erros de configuração (YAML inválido, valor desconhecido) aparecem como mensagem dentro do bloco, nunca como exceção que derruba a página.

Comportamento comum a todas as views:

- Mostrar o caminho do item como texto secundário quando a view não deixa a hierarquia óbvia.
- Clicar no título de um item que tem nota abre a nota. Item sem nota tem um botão "criar nota".
- Menu de contexto (ou menu "⋯") por item: abrir/criar nota, adicionar filho, mover para…, excluir.
- "Mover para…" abre um `SuggestModal` com busca por caminho, listando os pais válidos e usando `canMove`.
- Linha "+ Novo item": campo de texto no fim, Enter cria. O pai do novo item é o item do escopo quando `scope` é `this` ou `<id>`. Em `scope: all`, o pai é `null`. O tipo vem de `new_type`.

### 6.2 Views

**Tabela** (a principal):

- Colunas disponíveis: `title`, `type`, `status`, `start`, `end`, `tags`, `path`, `note`, `parent`. Padrão: `title, status, start, end, path`.
- Edição na própria célula: título (texto), status (select), datas (`<input type="date">`, ou `datetime-local` para reunião), tags (texto separado por vírgula).
- Indentação visual por profundidade relativa quando `sort: tree`.
- Cabeçalho com clique para ordenar é opcional.
- Linhas atrasadas (`end` anterior a hoje e status em `todo`, `doing` ou `blocked`) recebem uma marca visual.

**Kanban:**

- Colunas por status: `todo`, `doing`, `blocked`, `done`. `cancelled` só aparece se estiver em `status`.
- Card: título, ícone do tipo, caminho curto (os 2 últimos níveis), datas.
- Arrastar entre colunas muda o status (HTML5 drag and drop). Como o arrastar não é confiável em toque, todo card também tem um menu "Mover para coluna…".
- Botão "+" em cada coluna cria um item já com aquele status.
- Ordem dentro da coluna: por `start`, depois `created`. Sem ordenação manual.

**Árvore:**

- Lista indentada, com expandir/recolher por nó (estado em memória apenas).
- Cada linha: checkbox (marca `done` e desmarca para `todo`), título, status, datas.
- Botão "+ filho" em cada linha.

**Calendário** (somente leitura de datas, mas clicável):

- Visão mensal. Navegação anterior, próximo, hoje. Primeiro dia da semana configurável (padrão segunda).
- Quais datas cada item ocupa, conforme `date_field`:
  - `end` (padrão): reunião aparece no dia de `start`, com hora. Tarefa e atividade aparecem no dia de `end` (prazo). Se só tiver `start`, aparece nele.
  - `start`: tudo no dia de `start`.
  - `span`: aparece em cada dia entre `start` e `end`.
- Item sem nenhuma data não aparece. Mostrar a contagem dos que ficaram de fora.
- Clicar num chip abre um modal rápido com os campos editáveis e o botão de nota. Dia com muitos itens mostra "+N" que abre a lista.

**Gantt** (somente leitura no MVP):

- Linhas na ordem de árvore, com indentação.
- Barra de `start` a `end`, dias inteiros incluídos. Reunião ocupa o dia de `start` (largura mínima visível).
- Item só com `end`: losango no dia. Item só com `start`: ponto no dia. Sem datas: oculto, a não ser que `show_undated: true` (aí aparece numa seção "Sem datas" no fim).
- Eixo de tempo ajustado ao intervalo dos itens do resultado, com `zoom` (dia, semana, mês) e rolagem horizontal. Linha vertical em "hoje".
- Cor da barra por status, via classes CSS e variáveis do tema do Obsidian.
- Clicar numa linha abre o mesmo modal rápido do calendário.
- Implementar com CSS grid ou SVG. Sem biblioteca.

### 6.3 Bloco `item` (painel de propriedades na nota)

Bloco ` ```item ` sem configuração. Lê `item_id` do frontmatter da própria nota e mostra:

- O caminho como breadcrumb (cada ancestral que tem nota é um link para ela).
- Campos editáveis: título, status, início, fim, tags. O tipo aparece só como leitura.
- Botão para abrir o pai.

Se o `item_id` não existir na base (item excluído ou id errado), mostrar apenas um aviso claro dentro do bloco.

---

## 7. Notas, comandos e configurações

### Promover a nota

Ação "Criar nota" num item sem nota:

1. Calcular o caminho do arquivo: `Projetos/<título>.md` (project), `Reuniões/<YYYY-MM-DD do start> <título>.md` (meeting), `Tarefas/<título>.md` (task e activity). Pastas configuráveis. Sanitizar caracteres inválidos (`\ / : * ? " < > | # ^ [ ]`). Se o arquivo já existir, acrescentar ` (2)`, ` (3)` e assim por diante.
2. Criar a nota com o template do tipo (abaixo), com frontmatter `item_id: <id>`.
3. Gravar o caminho em `note` no registro.
4. Abrir a nota.

Se o usuário **renomear ou mover** a nota, atualizar `note` no registro (assinar `vault.on('rename')`). Se `note` apontar para um arquivo que não existe mais, resolver pelo `item_id` no frontmatter antes de desistir, e se não achar, mostrar o item como "sem nota" e oferecer criar de novo.

Títulos podem conter `—` e acentos, que são válidos em nomes de arquivo. Só os caracteres da lista acima são sanitizados.

### Templates embutidos

Todos começam com o frontmatter e o bloco `item`.

**Projeto e atividade:**

````markdown
---
item_id: <id>
---

```item
```

## Em aberto
```items
view: table
scope: this
status: [todo, doing, blocked]
columns: [title, type, status, start, end, path]
sort: tree
```

## Quadro
```items
view: kanban
scope: this
types: [task]
```

## Cronograma
```items
view: gantt
scope: this
```

## Calendário
```items
view: calendar
scope: this
```

## Notas
````

**Reunião:**

````markdown
---
item_id: <id>
---

```item
```

## Pauta

## Notas

## Decisões

## Tarefas desta reunião
```items
view: table
scope: this
types: [task]
columns: [title, status, end]
```
````

**Tarefa:** frontmatter, bloco `item`, seção `## Notas`, e uma seção `## Subitens` com bloco `items` (`scope: this`, tabela).

### Comandos

- "Novo projeto": pergunta o título, cria o item (type `project`, `start` hoje) **e já cria a nota** com o template de projeto, abrindo-a.
- "Inserir bloco items" (no editor): insere um bloco com a configuração padrão.
- "Criar nota para o item…": modal de busca de itens sem nota.
- "Ir para item…": modal de busca por caminho e título.
- "Recarregar dados".

### Configurações

Pasta de dados (padrão `_data`), pasta de notas por tipo (`Projetos`, `Reuniões`, `Tarefas`), primeiro dia da semana, mostrar `cancelled` por padrão (padrão: não).

---

## 8. Arquitetura sugerida

Base: o template oficial de plugin do Obsidian (TypeScript + esbuild). `manifest.json`: `id: work-items`, **`isDesktopOnly: false`**.

```
src/
  main.ts                   ciclo de vida do plugin, registro de blocos e comandos
  model/    types.ts  validate.ts  tree.ts  query.ts          (puros, sem 'obsidian')
  store/    storage.ts  jsonl.ts  store.ts  ids.ts            (puros, sem 'obsidian')
  blocks/   items-block.ts  item-block.ts  config.ts
  views/    table.ts  kanban.ts  tree.ts  calendar.ts  gantt.ts  shared.ts
  notes/    promote.ts  templates.ts
  ui/       modals.ts
  settings.ts
  styles.css
tests/                      vitest, usam samples/ como fixture
samples/                    items.jsonl
scripts/seed-dev-vault.mjs
dev-vault/                  gerado pelo seed (não versionar o conteúdo)
```

- **`Storage`** é uma interface pequena: `list(dir)`, `read(path)`, `write(path, data)`, `stat(path)`, `exists(path)`, `rename(from, to)`. Duas implementações: uma sobre `app.vault.adapter` (produção) e uma sobre `fs` ou memória (testes).
- `store.ts` expõe: `load()`, `get(id)`, `children(id)`, `create(partial)`, `update(id, patch)`, `move(id, parentId)`, `remove(id)`, `on('change', cb)`. Toda mutação atualiza `updated` e passa pela fila de escrita.
- **Compatibilidade móvel:** usar apenas APIs do Obsidian e DOM. Nada de `fs`, `path` ou `process` no código de produção.
- **Estilo:** só variáveis CSS do tema do Obsidian (`--background-modifier-border`, `--text-muted`, `--interactive-accent` e semelhantes), para respeitar temas claros e escuros. Todas as classes com prefixo `wi-`.

---

## 9. Dados de exemplo

O arquivo `items.jsonl` já foi validado (ids únicos, pais existentes, regras de tipo, sem ciclos, datas coerentes). **Hoje**, para efeito dos exemplos, é `2026-12-18`.

Conteúdo:

| Projeto | Estrutura | Itens (incluindo o projeto) |
|---|---|---|
| `prj-pesquisa-de-usabilidade-app` — Pesquisa de usabilidade — App de pagamentos | Com 5 atividades (Planejamento, Recrutamento, Campo — sessões, Análise e síntese, Entrega e readout) | 62 |
| `prj-artigo-interacao-humano-ia` — Artigo — interação humano-IA | Com 3 atividades (Revisão de literatura, Coleta e análise, Redação), em paralelo | 28 |
| `prj-portfolio-e-cases` — Portfólio e cases | Simples, só tarefas, sem atividades. Atravessa 2025 e 2026, sem data de fim | 18 |
| `prj-viagem-de-fim-de-ano` — Viagem de fim de ano | Simples, curto, no futuro próximo | 12 |

Totais: **120 itens** (4 projetos, 8 atividades, 27 reuniões, 81 tarefas). Datas de 2025 a 2027. Por status: 72 `done`, 20 `doing`, 25 `todo`, 2 `blocked`, 1 `cancelled`. Profundidade máxima: 5 (projeto = 0).

Casos de borda presentes de propósito:

- 2 itens **sem nenhuma data** (`tsk-pedir-3-depoimentos`, `tsk-ideias-de-novos-cases`).
- 4 itens **só com `end`** (prazo), por exemplo `tsk-confirmar-presenca-rodada-1`.
- 1 item **atrasado**: `tsk-enviar-termo-de-consentiment` (`end` 2026-12-11, status `doing`).
- 2 itens `blocked`, 1 `cancelled`.
- Itens de 2025 e de 2026 convivendo no mesmo arquivo e no mesmo projeto ("Portfólio e cases"), para testar views sem recorte por ano.
- Tarefa que gera reunião que gera tarefa que gera tarefa (o caminho mais fundo, da seção 3).
- Reuniões em dias seguidos e no mesmo dia (`Sessão P01` e `Sessão P02`, 2026-11-10).
- 14 itens com `note` preenchido (4 projetos e 10 reuniões). As notas **não existem** na amostra: o seed (abaixo) as cria.

Uso: os testes carregam `samples/` direto. O vault de desenvolvimento é montado pelo seed.

### `scripts/seed-dev-vault.mjs`

1. Cria `dev-vault/` com `.obsidian/` mínimo.
2. Copia `samples/items.jsonl` para `dev-vault/_data/items.jsonl`.
3. Para cada item com `note`, cria a nota nesse caminho com o template do tipo (seção 7), `item_id` correto. As notas de projeto já saem com os blocos `items`.
4. Cria `dev-vault/Hub.md` com um bloco `items` de `scope: all`, `status: [todo, doing, blocked]`, `sort: start`, para testar filtros globais.
5. Liga o plugin ao vault (cópia ou link de `main.js`, `manifest.json`, `styles.css` para `dev-vault/.obsidian/plugins/work-items/`) e ativa-o em `community-plugins.json`.

Deve ser idempotente (rodar de novo reinicia o vault a partir das amostras).

---

## 10. Marcos e critérios de aceite

Implementar nesta ordem. Parar e relatar ao fim de cada marco.

**M0. Esqueleto**
Repositório com build (`npm run dev`, `npm run build`), vitest, seed do vault de desenvolvimento. O plugin carrega no Obsidian com um comando de teste.
Aceite: abrir `dev-vault` no Obsidian mostra o plugin ativo e as 14 notas criadas.

**M1. Modelo e armazenamento (sem interface)**
`model/` e `store/` com testes sobre `samples/`.
Aceite, em testes:
- `load()` devolve 120 itens, com as contagens por tipo e status da seção 9.
- `subtree("prj-pesquisa-de-usabilidade-app")` tem 61 itens. `subtree("act-campo-sessoes")` tem 26. `subtree("prj-portfolio-e-cases")` tem 17. `subtree("prj-viagem-de-fim-de-ano")` tem 11.
- O caminho de `tsk-cortar-clipes-de-dificuldade` é exatamente o da seção 3.
- `canMove` recusa mover um projeto para dentro de um descendente seu, recusa atividade fora de projeto e aceita tarefa com `parent_id: null`.
- Criar, editar e excluir geram diffs mínimos: só a linha afetada muda no arquivo (comparar o arquivo antes e depois), e item novo vai para o fim.
- O carregamento funciona com as linhas embaralhadas (filho antes do pai). Ids repetidos em linhas diferentes: vale a de maior `updated`. Campo desconhecido numa linha sobrevive à reescrita. Linha inválida é ignorada sem derrubar o carregamento.
- Recarregar após alteração externa reflete a mudança.

**M2. Bloco `items` e tabela editável**
Aceite:
- Na nota do projeto de pesquisa, `view: table`, `scope: this`, `status: [todo, doing, blocked]` mostra **21** itens.
- Editar título, status e data numa célula persiste no `.jsonl` e atualiza `updated`.
- Digitar um nome na linha "+ Novo item" e dar Enter cria uma tarefa filha do projeto, sem data, que aparece sem recarregar a página.
- Configuração inválida mostra mensagem no bloco. Nota sem `item_id` com `scope: this` mostra mensagem clara.
- O mesmo item editado em duas views abertas ao mesmo tempo atualiza as duas.

**M3. Kanban e árvore**
Aceite:
- No Kanban do projeto de pesquisa com `types: [task]`: `todo` 6, `doing` 7, `blocked` 2, `done` 21 (e `cancelled` oculto, 1 tarefa).
- Arrastar um card muda o status e persiste. O menu "Mover para coluna…" faz o mesmo.
- Na árvore, o checkbox alterna `done` e `todo`, e "+ filho" cria um item com o `parent_id` certo em qualquer profundidade.
- "Mover para…" troca o pai respeitando `canMove`.

**M4. Notas**
Aceite:
- "Criar nota" num item sem nota cria o arquivo no caminho esperado, com `item_id`, grava `note` e abre a nota.
- O bloco `item` mostra o breadcrumb e permite editar os campos, e a edição aparece nas views de outras notas.
- Renomear ou mover uma nota no Obsidian atualiza `note` no registro.
- "Novo projeto" cria item e nota juntos.
- Excluir um item com nota avisa que a nota permanece.

**M5. Calendário e Gantt**
Aceite:
- Calendário de dezembro de 2026 no projeto de pesquisa (`date_field: end`): as reuniões aparecem nos dias de `start` (Sessão P07 em 01/12, P08 em 03/12, P09 em 10/12, P10 em 17/12, P11 em 21/12; checkpoints em 04/12 e 18/12).
- Itens sem data ficam fora do calendário e do Gantt, e a contagem dos omitidos aparece.
- Gantt do projeto de pesquisa: as atividades se sobrepõem (Campo, Análise e síntese) e os filhos aparecem indentados. Itens só com `end` viram losango. A linha de "hoje" cai em 2026-12-18.
- Clicar num chip ou barra abre o modal de edição.

**M6. Acabamento**
Aceite:
- Detecção de mudança externa (focus e polling) funciona: alterar um `.jsonl` por fora atualiza as views abertas.
- Funciona no Obsidian mobile (ou, se não der para testar, não há nenhum uso de API exclusiva de desktop no código).
- Temas claro e escuro legíveis.
- Configurações e comandos da seção 7 completos.
- Nenhuma exceção não tratada no console ao abrir `Hub.md` (`scope: all`) com os 120 itens, e a renderização inicial de qualquer view leva menos de 200 ms.

---

## 11. Armadilhas conhecidas

- Re-renderizar uma view enquanto o usuário digita numa célula rouba o foco: respeitar a regra de não re-renderizar com campo focado.
- O Live Preview pode montar e desmontar blocos várias vezes ao editar a nota. Todo listener precisa ser removido no `onunload` do `MarkdownRenderChild`.
- Reescrever o arquivo inteiro a cada edição é aceitável nesse volume (milhares de itens), mas as escritas precisam ser serializadas e com debounce para não colidir.
- Datas: tratar `YYYY-MM-DD` como data local. Não passar por `new Date("YYYY-MM-DD")` sem cuidado, porque isso interpreta como UTC e pode deslocar o dia. Montar a data com ano, mês e dia explicitamente.
- Ordenar strings ISO de data e hora lexicograficamente é correto, e vale para o `updated`/`created`.
- Nomes de arquivo com `—`, acentos e espaços são válidos. Sanitizar só o conjunto da seção 7.

---

## 12. Decisões registradas e para depois

- **Fonte da verdade:** os campos de cada item vivem **só** no JSONL. A nota guarda o `item_id` e o texto livre, e nenhum campo de status, data ou pai.
- **Espelho no frontmatter (fase 2):** para o Obsidian enxergar os itens promovidos (busca, grafo, Bases), uma fase futura pode copiar os campos para o frontmatter da nota, **só no sentido JSONL para nota**. O JSONL continua mandando. Não implementar no MVP, mas não tomar nenhuma decisão que o impeça.
- **Calendário (fase 2):** o Google Calendar manda em título, início, fim e participantes de reuniões. O JSONL manda em todo o resto (pai, status, nota, tarefas filhas). Eventos novos entram como reunião sem pai (caixa de entrada). O campo `event_id` já existe por isso.
- **Planilha (fase 2):** projeção de leitura. Um script lê o `items.jsonl`, calcula `path` e ano, e escreve uma tabela achatada numa Google Sheet, apenas num sentido.
- Os três pontos acima dependem de o esquema da seção 3 se manter estável. Mudanças no esquema devem ser aditivas.

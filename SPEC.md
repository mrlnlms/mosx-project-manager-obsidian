# Work Items — plugin Obsidian

Descreve **o produto como ele é hoje**. Mudou o comportamento, muda este arquivo no mesmo commit. A especificação original do MVP e os marcos estão no histórico do git (até o commit `ca5f5d8`). Uso no dia a dia: `COMO-USAR.md`. Regras de trabalho: `CLAUDE.md`.

---

## 1. Objetivo

Gestão de projetos dentro do Obsidian, só com um plugin, offline: um banco de itens leves com views embutidas e editáveis nas notas.

- **Um item é um registro leve (uma linha de JSON) e só vira nota quando o usuário pede.** Evita centenas de arquivos quase vazios.
- Itens geram itens, sem limite de profundidade: uma reunião gera tarefas, uma tarefa gera subtarefas.
- Criar é digitar um nome. Datas e o resto vêm depois.
- O caminho (`Projeto / Reunião 1 / Tarefa 2`) é calculado, nunca armazenado.

## 2. Fora do escopo

Google Calendar (o campo `event_id` existe para isso), Google Sheets, recorrência, anexos, multiusuário, histórico geral de desfazer e refazer (há "Desfazer" só na exclusão) e sincronização própria. O plugin convive com a sincronização do vault (§4), mas não sincroniza nada.

---

## 3. Modelo de dados

Chaves **nesta ordem** ao serializar:

| Campo | Tipo | Regra |
|---|---|---|
| `id` | string | Único. Formato na §4. |
| `type` | `project` \| `activity` \| `meeting` \| `task` | |
| `parent_id` | string \| null | Ver hierarquia. |
| `title` | string | Não vazio. |
| `status` | `todo` \| `doing` \| `blocked` \| `paused` \| `done` \| `cancelled` | Vale para todos os tipos. Em reunião, `todo` = agendada. Não há "abortado": Cancelado cobre. |
| `start`, `end` | string \| null | `YYYY-MM-DD`; em reunião, `YYYY-MM-DDTHH:mm`. Horário local, sem fuso. |
| `tags` | string[] | Sem `#`. |
| `note` | string \| null | Caminho da nota. |
| `event_id` | string \| null | Reservado; sempre preservado. |
| `created`, `updated` | string | `YYYY-MM-DDTHH:mm:ss`, local. |
| `deleted` | boolean | Exclusão lógica. |
| `depends_on` | string[] | Ids que precisam terminar antes de o item começar. |
| `order` | number | Posição manual entre os irmãos. |
| `description` | string | Texto livre curto. O texto longo é a nota. |
| `category` | string | Só em projeto, texto livre, nunca preenchida sozinha. |

Os quatro últimos só são gravados quando existem. Mudança no esquema é sempre aditiva. Chaves desconhecidas são preservadas, depois das conhecidas, na ordem original.

### Hierarquia

- Projeto não tem pai. Atividade fica direto dentro de projeto. Tarefa e reunião ficam em qualquer lugar, inclusive soltas.
- Ciclos são proibidos nas mutações.
- **Dados com problema** (edição externa, sincronização) não somem: item com pai ausente aparece como raiz; em ciclo de pais, o de menor id aparece como raiz. Os dois recebem ⚠. Mover o item marcado conserta.

### Datas

- Reunião exige início e fim com hora; criada sem data, recebe hoje, 09:00–10:00.
- `start <= end`. Os demais tipos podem ter uma, duas ou nenhuma data.
- As regras de data e hierarquia são checadas nas mutações, não no carregamento.

### Troca de tipo

- Só são oferecidos os tipos válidos no lugar (`typeChoices`). Item com atividades dentro só pode ser projeto.
- Virar reunião põe o dia do item (início, senão fim, senão hoje) das 09:00 às 10:00. Deixar de ser reunião mantém só o dia.
- O id mantém o prefixo antigo, exceto ao virar ou deixar de ser projeto: aí nasce um id novo, e filhos e dependências são reapontados (o prefixo `prj-` marca a nota, §7).

### Ordem

Irmãos com `order` vêm antes, em ordem crescente; depois os sem `order`, por `start` e `created`. `reorder` renumera os irmãos e só reescreve quem mudou de posição. Criar no início grava só o item novo, com `order` menor que o dos irmãos (pode ser negativo), para não mexer no YAML dos projetos com nota.

### Dependências

Fim → início. `canDepend` recusa o próprio item, ancestral ou descendente, repetida e ciclo. Pré-requisito excluído é ignorado na exibição, mas o id continua gravado. O status não muda sozinho.

---

## 4. Armazenamento

- `_data/items.jsonl` (pasta configurável): UTF-8, um objeto por linha, `\n` no fim. Lido inteiro em memória. Projetos com nota são a exceção (§7).
- O arquivo só é criado na primeira gravação. Um arquivo vazio criado ao abrir poderia concorrer com o que a sincronização ainda vai trazer.
- A ordem das linhas não tem significado. Editar muda a linha no lugar; item novo vai para o fim: **o diff é mínimo**.
- Linha inválida (JSON quebrado, sem id, tipo ou status desconhecido, título vazio) é ignorada no índice, com aviso no console, e **preservada** no arquivo.
- Id repetido: vale o maior `updated`.
- Id novo: `<prj|act|mtg|tsk>-<slug até 28>-<4 base36>`.

### Escrita

Fila serial, espera de ~300 ms para juntar edições e gravação do pendente ao descarregar. Leituras do arquivo passam pela mesma fila.

**Gravar nunca descarta o que está no disco.** A escrita usa `adapter.process` (lê, altera e grava sem brecha). Se o conteúdo não é o último que conhecíamos, porque mudou por fora ou porque a carga falhou, as linhas são mescladas (`store/merge.ts`), comparando o último estado conhecido, a memória e o disco:

| Situação | Resultado |
|---|---|
| Item novo só de um lado | fica |
| Mesmo item, campos diferentes | ficam as duas mudanças |
| Mesmo item, mesmo campo | vale o `updated` mais recente (empate: o daqui) |
| A combinação fere as regras de campo (ex.: início depois do fim) | vale inteiro o lado mais recente |
| Linha removida por fora | continua removida, a não ser que tenha sido editada aqui |
| Arquivo vazio ou ausente | regrava o que está em memória |

Falha ao gravar avisa uma vez e é tentada de novo na próxima checagem ou edição. "Recarregar dados" se recusa a rodar com mudança não gravada.

A mesclagem vale para o arquivo que chega ao vault. Se o serviço de sincronização criar uma cópia de conflito em outro arquivo, o plugin não a lê.

### Mudança externa

`vault.on('modify')` não é confiável para `.jsonl`. O `mtime` é comparado quando a janela ganha foco e a cada ~5 s, com alguma view montada e a aba visível. Com escrita pendente não há recarga: a própria escrita junta as mudanças.

---

## 5. Consulta (`model/query.ts`)

Aplica escopo, tipos, status, tags, categoria, profundidade e ordenação.

- Sem `status`, vale tudo menos `cancelled` (ou tudo, com "Mostrar cancelados").
- **Projeto parado (`paused` ou `cancelled`) leva os itens junto**, sem mudar o status deles. No quadro e no calendário eles somem; nas outras views aparecem só se o filtro incluir o status do projeto. Filtro só de parados traz o projeto com tudo dentro, em qualquer view. Com o próprio projeto como escopo, vale o status de cada item. Projeto `done` não esconde nada, para o que sobrou aberto ser notado.
- `category` traz o projeto e tudo dentro dele.
- **Atrasado:** `end` antes de hoje e status `todo`, `doing` ou `blocked`.

---

## 6. Interface

### 6.1 Bloco `items`

YAML num bloco de código. Funciona em leitura e em Live Preview.

| Chave | Valores | Padrão |
|---|---|---|
| `view` | `table`, `kanban`, `tree`, `calendar`, `gantt` | `table` |
| `views` | lista de views, ou de mapas com `name`, `view` e chaves próprias (abas) | — |
| `scope` | `this` (item da nota), `all` ou um id | `this` |
| `include_self` | mostra o próprio item do escopo | `false` |
| `types`, `status`, `tags`, `category` | listas | — |
| `unassigned` | só itens fora de projeto | `false` |
| `depth` | níveis abaixo do escopo; 0 = todos | `0` |
| `sort` | `tree`, `start`, `end`, `title`, `created`, `updated` | `tree` |
| `columns` (tabela) | `title`, `type`, `status`, `start`, `end`, `tags`, `path`, `note`, `parent`, `depends`, `category` | `title, status, start, end, path` |
| `new_type` | tipo sugerido ao adicionar | `task` |
| `zoom` (Gantt) | `day`, `week`, `month` | `week` |
| `show_undated` (Gantt) | mostra os sem data | `true` |
| `date_field` (calendário) | `start`, `end`, `span` | `span` |
| `width` | `readable` ou `full` (largura do painel; dentro de callout, a do callout) | `readable` |

- Em `views`, as chaves de fora valem para todas as abas e as da aba sobrescrevem. `view` e `views` juntos é erro. A aba escolhida é lembrada por nota e conteúdo do bloco, em `data.json`.
- Erro de configuração, ou `item_id` ausente, vira mensagem dentro do bloco, nunca exceção.
- **O bloco não se redesenha com um campo focado nem durante um arraste.** A atualização entra ao sair do campo.

**"+ Adicionar"** (todas as views) abre uma linha ou cartão ainda não gravado, com nome e tipo. Enter grava e deixa outra aberta; sair grava o que tem nome; Esc descarta. Só oferece tipos válidos e visíveis ali. O item nasce no primeiro status e na categoria do filtro.

**Painel lateral:** um só, na barra direita, reaproveitado para editar qualquer item a partir de qualquer view. Projeto ganha "+ Atividade" e "+ Tarefa".

**Menu do item:** botão direito, ou "⋯" onde houver. "Mover para…" é estrito e só lista pais válidos.

### 6.2 Views

**Tabela**

- Clicar no nome edita ali mesmo; Tab e Shift+Tab mudam o recuo, sem sair do escopo. Ao lado do nome: ícone de nota e seta diagonal, que abre o painel.
- No canto da linha, dois ícones adicionam dentro do item, no fim ou no início. O "+ Adicionar" de baixo segue a ordem natural; o de cima põe no início.
- Alça à esquerda (com `sort: tree`): soltar no meio de uma linha põe dentro dela; entre linhas, a altura dá a posição e o deslocamento horizontal, o recuo. Atividade levada para fora de projeto vira tarefa, com aviso.
- Caixas de seleção, Shift para intervalo. Marcar um item não marca os de dentro; o que sai do filtro sai da seleção. Em lote: status, mover, excluir (com "Desfazer") e arrastar.
- Colunas de largura fixa. Botão no cabeçalho expande ou recolhe tudo.

**Quadro**

- Colunas `todo`, `doing`, `blocked`, `done`. `paused` aparece se o bloco pedir ou houver item pausado; `cancelled`, se estiver em `status` ou, sem `status` no bloco, com "Mostrar cancelados".
- Arrastar muda o status; no toque, "Mover para coluna…" no menu.

**Árvore:** lista indentada, com caixa de feito, recolher e adicionar filho. Sempre em ordem de árvore.

**Calendário**

- Mês em semanas. O item é uma barra contínua entre o primeiro e o último dia, em até 3 faixas (prioridade: reunião, tarefa, atividade, projeto); o resto vira "+N".
- Arrastar move, mantendo duração e horário. Com `date_field: span`, as bordas esticam. Com `start`, item só com fim aparece no fim.
- "N sem data" abre uma lista ao lado, de onde se arrasta para um dia. Clicar num dia abre um item novo com aquela data.

**Gantt**

- Sempre em ordem de árvore. Eixo: intervalo dos itens (inclusive os recolhidos) e hoje, mais ou menos 3 dias, preenchendo a largura. Px por dia: 28, 10 e 3,5 (dia, semana, mês).
- Arrastar a barra move; as bordas mudam só uma data. Reunião move inteira. Só fim: losango. Só início: ponto.
- Sem período completo: clicar na linha marca o dia, arrastar marca o período. A linha não muda de lugar ao ganhar data, até trocar de aba.
- A bolinha na ponta da barra, arrastada até outra linha, cria a dependência. Seta vermelha: o dependente começa antes do fim do pré-requisito. Clicar na seta remove.
- Recolhe e reordena como a tabela.

Clicar numa barra, sem arrastar, abre o painel lateral.

### 6.3 Bloco `item`

Painel de campos na nota de atividade, reunião ou tarefa, lido do `item_id` do frontmatter: caminho, campos, pai e botões de adicionar. A nota de projeto não o traz: usa o botão "Editar projeto" no cabeçalho da aba.

### 6.4 Hub

Aba própria, por ícone na barra lateral ou comando. Quatro visualizações (Tabela, Quadro, Agenda, Cronograma), cada uma com seus filtros de Projeto, Tipo e Status, gravados em `data.json`. "Sem projeto" é um filtro e mostra a coluna `parent`, com "Mover para…". O hub não mostra nem filtra categoria.

---

## 7. Notas, comandos e configurações

### Atividade, reunião e tarefa

Os dados ficam sempre no JSONL. "Criar nota" gera `Reuniões/<data> <título>.md` ou `Tarefas/<título>.md`, com `item_id` e o template do tipo. Renomear ou mover a nota atualiza `note`. Nota sumida é procurada pelo `item_id`; se não for achada, o item volta a "sem nota".

### Projeto: com ou sem nota

Os dados de um projeto ficam em **um lugar só**:

| | Sem nota | Com nota |
|---|---|---|
| Onde | linha no JSONL | frontmatter (`status`, `start`, `end`, `category`, `tags`, `description`, `depends_on`, `order`) |
| Título | `title` | nome do arquivo |

`ItemIndex` junta as duas origens; as views não sabem a diferença.

- **A marca é `item_id` com prefixo `prj-`.** Pasta ou propriedades como `tipo` nunca ativam nada.
- **Criar:** "Novo projeto" nasce com nota; pelo hub ou por uma tabela, sem.
- **Gerenciar uma nota existente:** completa só as propriedades que faltam e acrescenta um bloco `items` se não houver. Se existir projeto sem nota com o mesmo nome, pergunta se é para vincular ou criar outro.
- **Vincular** a uma nota existente: ela não é renomeada, o projeto assume o nome dela; campos preenchidos do projeto valem, os vazios não apagam o que está na nota, e as tags se somam.
- **Desvincular** tira só o `item_id` e devolve os dados ao JSONL.
- **Nota apagada, ou sem `item_id`:** o projeto continua sem nota, com os itens e o que foi editado. Se a nota voltar, reassume; vale o lado com `updated` mais recente. Nota apagada com o Obsidian fechado não é percebida: os itens aparecem em "Sem projeto".
- **Excluir** solta a nota, que fica no vault, e tem "Desfazer". Se a nota foi apagada nesse meio-tempo, o projeto volta sem ela.
- A linha só sai do JSONL depois que a nota foi gravada. A edição grava só os campos que mudaram; falha desfaz em memória e avisa.
- Valor inválido no YAML fica como está, com ⚠ na linha. YAML quebrado mantém o último estado lido. `item_id` repetido: vale a nota mais antiga.
- Projeto antigo com nota mas dados no JSONL continua funcionando. "Passar projetos do JSONL para as notas" migra e guarda uma cópia do arquivo.

### Templates

Em `notes/templates.ts`. Projeto e atividade têm um bloco com quatro abas: Em aberto, Quadro (`types: [task, meeting]`), Cronograma e Calendário.

### Comandos

Novo projeto · Abrir hub de projetos · Gerenciar esta nota como projeto · Passar projetos do JSONL para as notas · Criar nota para o item… · Ir para item… · Recarregar dados · Inserir bloco items.

### Configurações

Pasta de dados, pasta de notas por tipo, primeiro dia da semana, mostrar cancelados.

---

## 8. Arquitetura

```
src/
  main.ts            ciclo de vida, blocos, comandos, checagem de mudança externa
  model/             tipos, validação, árvore, consulta, datas, calendário, projeto   (puro)
  store/             storage, jsonl, merge, store, ids, projects                      (puro)
  notes/             criação e vínculo de notas, projetos no frontmatter, templates
  blocks/            configuração e montagem dos blocos e do hub
  views/             tabela, quadro, árvore, calendário, Gantt, hub, painel lateral
  ui/                ações, campos, modais
  vault-storage.ts   Storage sobre app.vault.adapter
tests/               vitest, com samples/items.jsonl
scripts/             seed do vault de dev e smoke no Obsidian
```

- `Storage` (disco) e `ProjectNotes` (notas de projeto) são as únicas saídas do store, com implementação em memória para os testes.
- Toda mutação passa pelo `Store`, que atualiza `updated`, refaz o `ItemIndex` (imutável) e avisa as views.

---

## 9. Amostra

`samples/items.jsonl`, fixture oficial: 120 itens (4 projetos, 8 atividades, 27 reuniões, 81 tarefas); 72 `done`, 20 `doing`, 25 `todo`, 2 `blocked`, 1 `cancelled`; profundidade máxima 5. "Hoje" nos exemplos é `2026-12-18`.

Casos de propósito: 2 itens sem data, 4 só com fim, 1 atrasado (`tsk-enviar-termo-de-consentiment`), reuniões no mesmo dia, itens de 2025 e 2026 no mesmo projeto, 14 itens com `note` (as notas são criadas pelo seed).

---

## 10. Aceite

Números que os testes conferem no projeto de pesquisa: 21 itens em aberto na tabela; no quadro de tarefas, `todo` 6, `doing` 7, `blocked` 2, `done` 21; subárvores 61, 26, 17 e 11.

- `npm test`: domínio, gravação, mesclagem, falhas de disco e sequências aleatórias com projetos com e sem nota (nada se perde, e reabrir dá o mesmo estado).
- `npm run smoke`: views, edição, arrastes, gravação e notas no Obsidian real. Redesenhar qualquer view com a amostra leva menos de 200 ms.

---

## 11. Armadilhas

- Sair de um campo e tirá-lo do DOM no `blur` impede o `focusout` de chegar ao bloco. Usar `focusout`.
- O Live Preview monta e desmonta blocos várias vezes: todo listener sai no `onunload`.
- `new Date("YYYY-MM-DD")` interpreta como UTC.
- Mesclar muda a posição das linhas: o índice de posições precisa ser refeito junto.

---

## 12. Para depois

- **Google Calendar:** ele mandaria em título, horário e participantes das reuniões; o JSONL, em todo o resto. Evento novo entraria como reunião sem pai.
- **Planilha:** projeção só de leitura do JSONL, com caminho e ano calculados.
- **Espelho no frontmatter** de atividades, reuniões e tarefas com nota, só no sentido JSONL → nota.

Nenhuma decisão pode impedir esses pontos.

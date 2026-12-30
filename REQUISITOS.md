# Requisitos técnicos

O que o plugin precisa garantir, como os dados são guardados e como o código se divide. O uso está em [COMO-USAR.md](COMO-USAR.md); a apresentação, no [README.md](README.md).

O que está marcado como **em teste** convive com uma alternativa e pode sair.

## 1. Escopo

Gestão de projetos pessoal, dentro de um vault do Obsidian.

**Fora do escopo:** sincronização própria, recorrência, anexos e vários usuários.

## 2. Requisitos funcionais

### Itens e hierarquia

| | Requisito |
|---|---|
| RF1 | Há quatro tipos de item: projeto, atividade, reunião e tarefa. |
| RF2 | Projeto não tem pai. Atividade só fica direto num projeto. Reunião e tarefa ficam dentro de qualquer item ou soltas. |
| RF3 | Um item não pode ficar dentro de si mesmo nem de um descendente. |
| RF4 | Arrastar uma atividade para onde ela não cabe a converte em tarefa, com aviso. "Mover para…" só oferece lugares que servem. |
| RF5 | Item com dado incoerente (pai ausente, ciclo) aparece com ⚠ e nunca some. |

### Notas

| | Requisito |
|---|---|
| RF6 | Item só vira nota a pedido do usuário. |
| RF7 | O que marca uma nota como projeto é a propriedade `item_id` com prefixo `prj-`. Pasta ou outras propriedades não ativam nada. |
| RF8 | Excluir um projeto não apaga a nota. Se a nota some, o projeto continua, sem nota. |

### Datas, status e dependências

| | Requisito |
|---|---|
| RF9 | Reunião tem início e fim com hora. Os outros têm datas opcionais, sem hora, e o início não passa do fim. |
| RF10 | A data de projeto e atividade é a que o usuário põe. O período planejado é calculado do que está dentro, aparece ao lado e nunca é gravado. |
| RF11 | Horário reservado de tarefa é separado do prazo e nunca muda início nem fim. |
| RF12 | Há seis status de fábrica, e o usuário pode criar outros, com cor e se contam como feito. |
| RF13 | Mudar o status de um item não muda o de nenhum outro, por hierarquia nem por dependência. |
| RF14 | Projeto pausado ou cancelado leva os itens junto nas visualizações, sem alterar o status deles. |
| RF15 | Dependência é do tipo "termina antes de começar". O conflito é mostrado, e as datas não são corrigidas sozinhas. |

### Interface

| | Requisito |
|---|---|
| RF16 | O hub tem cinco visualizações fixas (Início, Tabela, Cronograma, Calendário e Quadro) e as que o usuário criar. |
| RF17 | Todo item tem uma página, com campos, notas e as visualizações do que há dentro dele, no hub ou no painel lateral (onde abre: **em teste**). |
| RF18 | O explorador da esquerda mostra só a hierarquia e os nomes, e cria, renomeia e move no lugar (**em teste**). |
| RF19 | As visualizações podem ser embutidas em qualquer nota, pelos blocos `items` e `item` ou por uma base. |
| RF20 | Editar é no painel ou no próprio lugar, não em janela. Criar também, menos no Início e nos modos Ano e Lista do calendário. |
| RF21 | `Cmd/Ctrl+Z` desfaz até 100 ações nos itens, enquanto o Obsidian estiver aberto. Uma ação em vários itens é um passo só. Desfazer não passa por cima do que mudou depois. |

Desfazer não cobre criar, vincular e desvincular notas. Mudar o tipo de um projeto com nota esvazia o histórico.

## 3. Requisitos não funcionais

| | Requisito |
|---|---|
| RNF1 | **Nenhuma gravação descarta o que está no disco.** O que mudou por fora é juntado, campo a campo. |
| RNF2 | **O esquema só cresce.** Chaves desconhecidas e linhas inválidas são preservadas. |
| RNF3 | **Diferença mínima no arquivo:** editar muda a linha no lugar, e item novo vai para o fim. |
| RNF4 | **Sem dependências de runtime** e sem acesso à rede. |
| RNF5 | **Compatível com o celular no código:** nada de `fs`, `path`, `process` ou `electron` em `src/`. O uso no celular ainda não foi testado. |
| RNF6 | **Segue o tema:** CSS só com variáveis do Obsidian e, onde existem, as classes nativas. |
| RNF7 | **Bases grandes continuam usáveis:** só se desenha o conteúdo perto da tela, e bloco escondido não se redesenha. `npm run stress` mede. |
| RNF8 | **Erro não derruba a nota:** configuração inválida vira mensagem dentro do bloco. |
| RNF9 | **Falta de API interna não derruba o plugin:** a tela mostra um aviso ou usa a alternativa pública. |

### Compatibilidade

| Recurso | Obsidian |
|---|---|
| Plugin e blocos `items` e `item` | 1.5.7 (mínimo declarado no `manifest.json`) |
| Tabela do hub e bases de itens | 1.10, com o Bases ligado |
| Escolher e ordenar as colunas do Quadro pelo menu Group | 1.14.3 |
| Versão usada no desenvolvimento e nos testes | 1.16 |

## 4. Dados

### Onde ficam

| Dado | Lugar |
|---|---|
| Atividades, reuniões, tarefas e projetos sem nota | `items.jsonl`, na pasta do plugin, um item por linha |
| Projetos com nota | propriedades da nota; o título é o nome do arquivo |
| Configurações, status criados e visualizações | `data.json`, na pasta do plugin |
| Larguras, recolhidos e outros estados de tela | armazenamento local do aparelho |

Um projeto fica num lugar só, nunca nos dois.

### Campos de um item

| Chave | Conteúdo |
|---|---|
| `id` | `<prefixo>-<nome>-<4 caracteres>`; o prefixo é `prj`, `act`, `mtg` ou `tsk` |
| `type` | `project`, `activity`, `meeting`, `task` |
| `parent_id` | id do item que o contém, ou `null` |
| `title` | obrigatório |
| `status` | `todo`, `doing`, `blocked`, `paused`, `done`, `cancelled`, ou o nome de um status criado |
| `start`, `end` | `AAAA-MM-DD`; em reunião, `AAAA-MM-DDTHH:mm` |
| `note` | caminho da nota, ou `null` |
| `event_id` | reservado para o Google Calendar |
| `created`, `updated` | data e hora locais |
| `deleted` | `true` no item excluído, cuja linha continua no arquivo |
| `depends_on` | ids dos que precisam terminar antes |
| `slots` | horários reservados: `[{ "start", "end" }]` |
| `description`, `category`, `color` | textos opcionais; a cor é só de projeto |
| `order` | posição manual entre irmãos |
| `board_order` | posição manual na coluna do Quadro, separada de `order` |
| `done_at` | quando virou Feito |

De `depends_on` em diante, a chave só é gravada quando tem valor.

```json
{"id":"act-planejamento","type":"activity","parent_id":"prj-pesquisa-de-usabilidade-app","title":"Planejamento","status":"done","start":"2026-09-14","end":"2026-10-02","note":null,"event_id":null,"created":"2026-09-07T12:35:00","updated":"2026-10-02T18:35:00","deleted":false}
```

As datas são locais, sem fuso. A ordem das linhas não tem significado.

### Mudança externa

O arquivo pode mudar por fora: sincronização, outro aparelho, um script. O plugin compara a data de modificação ao voltar o foco e a cada 5 segundos. Ao gravar, lê o arquivo de novo e junta:

- campo mudado de um lado só: vale esse lado;
- mudado dos dois: vale o `updated` mais recente;
- se a combinação ficar inválida (início depois do fim, por exemplo): vale o item mais recente inteiro.

### Limites conhecidos

- Desinstalar o plugin apaga o `items.jsonl`.
- O Obsidian Sync não leva esse arquivo.

## 5. Arquitetura

```text
views/  blocks/  bases/  ui/     telas, blocos das notas, integração com o Bases, controles
              │
           store/                itens em memória, gravação, junção, histórico
              │
           model/                regras puras: hierarquia, datas, planejado, consultas
```

| Pasta | Responsabilidade | Pode importar `obsidian` |
|---|---|---|
| `src/model/` | tipos, validação, árvore, período planejado, avisos, calendário, ordem no Quadro | não |
| `src/store/` | leitura e gravação do JSONL, junção com o disco, projetos em notas, desfazer | não |
| `src/notes/` | criar, vincular e ler notas | sim |
| `src/views/` | as telas, feitas com DOM, CSS e SVG | sim |
| `src/blocks/` | blocos `items` e `item` | sim |
| `src/bases/` | hub e bases de itens | sim |
| `src/ui/` | campos, menus, janelas e teclas de desfazer | sim |

- **Disco:** só pela interface `Storage`, que não tem um "gravar por cima". O `VaultStorage` a implementa no Obsidian, e o `MemoryStorage`, nos testes.
- **Notas de projeto:** só pela interface `ProjectNotes`.
- **Mudança nos itens:** passa pelo store, que valida, registra o passo de desfazer, grava e avisa as telas.
- **Consulta:** pelo `ItemIndex`, refeito a cada mudança. É ele que diz se um item está em aberto ou feito.

### API interna do Obsidian

Estas partes usam API não pública e podem quebrar numa atualização. Todas foram conferidas no Obsidian 1.16.2.

| Uso | Onde | Se faltar |
|---|---|---|
| Tabela, menus e barra do Bases | `bases/internals.ts` | a tela mostra um aviso |
| Editor Markdown da descrição | `ui/markdown-editor.ts` | campo de texto simples |
| Campo de data das propriedades | `ui/native-date.ts` | campo de data do plugin |
| Largura da barra lateral | `ui/panel-width.ts` | a largura é a do Obsidian |
| Etiqueta que segue o cursor no arraste | `views/explorer.ts` | arrastar funciona sem ela |

## 6. Verificação

| Comando | O que verifica |
|---|---|
| `npm test` | regras, store, junção e histórico, sem o Obsidian |
| `npm run build` | tipos e build de produção |
| `npm run smoke` | interações das telas no Obsidian real, com o app aberto em `Vault/` |
| `npm run stress` | tempo de cada visualização com bases grandes |

Uma mudança está pronta quando os três primeiros passam. Toque, celular e aparência são conferidos à mão.

## 7. Em aberto

- Nome do produto. Trocar o `id` muda a pasta do plugin, os comandos e o tipo das visualizações nas bases já criadas.
- O que fica do Início.
- Onde abre o item clicado no hub: nele ou no painel.
- Explorador, painel da direita ou os dois.
- Como o projeto que é nota se comporta nesse fluxo.

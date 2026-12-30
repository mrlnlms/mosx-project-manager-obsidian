# Como usar o Work Items

Roteiro para testar do zero: criar um projeto, pôr atividades e tarefas dentro dele e ver tudo nas abas.

**Você não escreve YAML para criar nada.** Projetos, atividades e tarefas nascem por comandos e botões. O YAML só aparece se você quiser montar uma visão sua numa nota qualquer (última seção).

Hierarquia: **projeto → atividade → tarefa**. Atividade só existe dentro de projeto. Tarefa pode ficar no projeto, numa atividade ou dentro de outra tarefa (subtarefa). Tudo fica gravado dentro do plugin, fora da lista de arquivos do vault, menos os dados de projeto com nota, que ficam nas propriedades dela.

---

## 1. Criar o projeto

1. No Obsidian, `Cmd+P` → **Work Items: Novo projeto**.
2. Digite o nome (ex.: `Mudança de apartamento`) → Enter.
3. A nota do projeto abre sozinha em `Projetos/`. O plugin já escreve nela:

````markdown
---
item_id: prj-mudanca-de-apartamento
---

## Itens
```items
scope: this
views:
  - name: Em aberto
    view: table
    status: [todo, doing, blocked]
    columns: [title, type, status, start, end, path]
    sort: tree
  - name: Quadro
    view: kanban
    types: [task, meeting]
  - name: Cronograma
    view: gantt
  - name: Calendário
    view: calendar
    date_field: span
```

## Notas
````

Esse texto não precisa ser tocado. No modo de leitura ou Live Preview ele vira:

- **Abas** (bloco `items`): Em aberto, Quadro, Cronograma, Calendário, com os filhos deste projeto.

Os campos do próprio projeto (status, datas, "Depende de", descrição) não aparecem na nota: ficam no botão **Editar projeto** (ícone de quadro) no canto superior direito da aba, que abre o painel lateral, com a tabela do que há no projeto embaixo deles.

## 2. Adicionar atividades

1. Na nota do projeto, clique em **Editar projeto** (canto superior direito da aba) e, na **Tabela** do painel, em **New**. Escolha o tipo **Atividade**.
2. Digite `Escolher apartamento` → Enter. Repita com `Fazer a mudança`.
3. As duas aparecem na aba **Em aberto**.

Para dar nota própria a uma atividade (com painel de campos no topo e as mesmas abas): ícone de nota ao lado do nome na tabela.

## 3. Adicionar tarefas

| Onde você está | Como criar | A tarefa fica dentro de |
|---|---|---|
| Nota do projeto, linha da atividade | ícones no canto direito da linha (adicionar no fim ou no início) | da atividade |
| Nota da atividade | **+ Adicionar** na tabela, ou **New** na tabela do painel | da atividade |
| Nota do projeto, tabela | **+ Adicionar** (em cima: entra no início; embaixo: no fim) | do projeto (sem atividade) |
| Linha de uma tarefa | ícones no canto direito da linha | da tarefa (subtarefa) |
| Aba Quadro | **+ Adicionar** no pé de uma coluna | do item da nota, já com o status da coluna |

Sugestão:

- Em "Escolher apartamento": `Listar bairros`, `Visitar 3 apartamentos`, `Assinar contrato`.
- Em "Fazer a mudança": `Contratar transportadora`, `Empacotar`, `Trocar endereço no banco`.
- Em "Empacotar": `Comprar caixas` (subtarefa).

Digite o nome e dê Enter: grava e abre outra linha. Esc fecha.

Errou o pai? **⋯** no fim da linha → **Mover para…**. Esse menu (também no botão direito) traz o que não tem botão na linha: mover, adicionar dependência, desvincular a nota do projeto e excluir.

### Reorganizar na tabela (aba Em aberto)

- **Cores nas bases e no hub (Tabela e Cronograma):** o status é um chip na mesma cor das barras do Cronograma; o tipo é o ícone, na coluna **Tipo** ou, se ela estiver desligada, ao lado do nome: projeto roxo, atividade ciano, reunião rosa, tarefa cinza.
- **Mudar o tipo:** a coluna Tipo é um seletor com só o que vale naquele lugar. Atividade só aparece se o pai for projeto. Reunião aparece sempre: o item ganha horário das 09:00 às 10:00 no dia dele (ou hoje), para você ajustar.
- **Arrastar:** passe o mouse na linha e pegue a alça ⋮⋮ à esquerda.
    - Solte **em cima** de uma linha (ela fica destacada) para pôr o item dentro dela.
    - Solte **entre** linhas (aparece uma linha azul) para mudar a posição. Arrastando para a esquerda ou direita você escolhe o nível: mais à esquerda tira de dentro.
    - Atividade solta dentro de algo que não é projeto vira tarefa, com um aviso.
- **Vários de uma vez:** marque as caixas no começo das linhas (Shift marca o intervalo). No rodapé dá para mudar o status, mover ou excluir.
- **Teclado:** no nome, **Tab** põe o item dentro do irmão de cima e **Shift+Tab** tira um nível.
- **Recolher:** a seta ao lado do título esconde ou mostra os filhos.

### Ordenar, filtrar e mudar larguras (cabeçalho da tabela)

- **Ordenar:** clique no nome da coluna (as setinhas ⇅ ao lado dele) ou escolha a ordem na janela do filtro. O primeiro clique ordena do menor para o maior, o segundo inverte e o terceiro volta à ordem normal. Os itens continuam dentro do pai: a ordem vale entre irmãos. Quem não tem valor fica no fim. Enquanto a tabela está ordenada assim, não dá para arrastar linhas.
- **Filtrar:** passe o mouse no cabeçalho e clique no ícone de filtro. Colunas de texto procuram um trecho, datas aceitam um período, e as outras mostram uma lista para marcar. Filtros de colunas diferentes se somam. O pai de um item encontrado aparece apagado, só para mostrar onde ele fica, e não entra em "selecionar tudo". O que você criar com o filtro ligado fica à vista até o filtro mudar.
- **Largura:** arraste a borda direita do cabeçalho. Dois cliques na borda voltam todas as colunas ao padrão.

Essas escolhas ficam guardadas para aquela tabela, naquela nota. Mudar o texto do bloco ou renomear a nota volta ao padrão.

Depois de reordenar manualmente, a ordem que vale é a sua, e não mais a data de início. Itens novos entram no fim.

## 4. Datas, status, abas e dependências

Dá para marcar as datas na tabela ou direto no Cronograma e no Calendário.

- **Em aberto:** preencha início e fim nas colunas de data; status pelo seletor. Item "Feito" sai desta aba.
- **Quadro:** arraste cartões entre colunas para mudar o status (tarefas e reuniões).
- **Cronograma:** arraste o meio da barra para mover; as bordas mudam só início ou só fim; clique abre o painel lateral. Em item sem data, clique na linha dele para marcar um dia, ou arraste para marcar o período.
- **Desfazer:** `Cmd+Z` (`Ctrl+Z` no Windows) volta a última ação feita nos itens, e `Cmd+Shift+Z` refaz. Vale no hub, nas bases de itens e no painel lateral, para criar, excluir, mover, arrastar e editar, até 100 ações, enquanto o Obsidian estiver aberto. Um aviso diz o que voltou. Com o cursor num campo de texto, desfaz a digitação; num bloco dentro de uma nota, vale depois de clicar numa barra dele. Não desfaz o que mexe em notas (criar, vincular, desvincular), e mudar o tipo de um projeto com nota esvazia o histórico.
- **Apagar as datas, no Cronograma e no Calendário:** clique na barra e ela ganha um contorno; `Delete` (ou a tecla de apagar) tira as datas, e o item continua. A barra que você acabou de arrastar já fica marcada. O aviso traz **Desfazer**, e `Esc` desmarca. No Cronograma, a linha fica livre para marcar de novo; no Calendário, o item vai para a lista "sem data", que se abre. Reunião não fica sem data.
- **Uma data só:** no Cronograma, só o início é uma bolinha e só o fim é um losango; no Calendário, o item ocupa aquele dia.
- **Datas no painel:** o que você digita é gravado ao sair do campo ou com Enter. Data incompleta volta à que estava; para apagar, limpe dia, mês e ano.
- **Modos do calendário:** no cabeçalho, **Dia**, **3 dias**, **Semana**, **Mês**, **Ano** e **Lista**; cada calendário lembra o seu. Clique no título para ir a uma data. Teclas, com o calendário em uso: `D`, `N`, `S`, `M`, `A` e `L` trocam de modo; `J`/`K` ou as setas avançam e voltam; `H` vai para hoje; `G` escolhe a data.
  - **Dia, 3 dias e Semana:** em cima, a faixa "dia todo", com as mesmas barras do mês; embaixo, as horas. Reuniões ficam na hora delas. Arraste para mudar de hora ou de dia, e as bordas de cima e de baixo para mudar a duração, de 15 em 15 minutos. O que coincide fica lado a lado. Clique ou arraste no vazio para criar uma reunião ou uma tarefa já com horário. No toque, segure antes de arrastar.
  - **Ano:** a cor de cada dia é a quantidade de prazos e reuniões nele (1, 2, 3 ou 4, 5 ou mais). Clique no dia ou no nome do mês para abri-lo.
  - **Lista:** os próximos dias que têm algo: primeiro o que tem hora, depois prazos e inícios.
- **Horário de tarefa:** reserva um tempo para fazer a tarefa, sem mudar o início nem o prazo. Na tarefa sem nenhum dos dois, os dias do horário fazem as vezes de data no Cronograma: aparecem com contorno tracejado e entram no período planejado e na folga de quem a contém. Marcou início ou fim, valem eles. Arraste a tarefa da faixa "dia todo" ou da lista "sem data" para uma hora, ou use **Horários** no painel lateral. Ela pode ter vários, e aparecem com contorno tracejado. Para tirar um, arraste-o para a faixa de cima, ou marque-o e aperte `Delete`. No mês, o horário só aparece quando cai fora do período da tarefa. Tarefa que vira reunião fica com o primeiro horário; a que vira projeto guarda todos (na nota, em `slots`), e eles voltam se ela voltar a ser tarefa.
- **Calendário:** itens com início e fim aparecem como barras que atravessam os dias. Arraste a barra para outro dia; arraste a borda esquerda ou direita para esticar ou encolher (um item de um dia vira de vários dias). Clique na barra abre o painel lateral; clique num dia cria um item nele. A cor é o status, como no Cronograma (ou o projeto, ver **Cor por** em "Itens no Bases"): forte em projeto e atividade, clara em tarefa e reunião. O ícone antes do nome é o do tipo. O dia de hoje tem um contorno, por cima das barras. Quem começa antes fica em cima; no mesmo dia, o mais longo (e, no empate, projeto, atividade, reunião e tarefa, nessa ordem). Feitos e cancelados vão para baixo de todos. A semana cresce com o que tem, até 8 linhas; "+N" lista o que não coube, e "N sem data" abre uma lista para arrastar até um dia.

Dependência ("só começa depois que aquela terminar"), ex.: `Empacotar` depende de `Assinar contrato`:

1. No Cronograma, passe o mouse na linha de "Assinar contrato": aparece uma bolinha na ponta direita da barra.
2. Arraste até a linha de "Empacotar" e solte. Surge uma seta (vermelha se "Empacotar" começa antes do fim de "Assinar contrato").
3. Para remover: clique na seta, ou o × no campo "Depende de".

Sem o Gantt: **⋯** na linha → **Adicionar dependência…**, ou o **+** do campo "Depende de".

### Início

Primeira visualização do hub e de um arquivo `.base` de itens novo, e `view: dashboard` nos blocos. São cartões com o que está em aberto:

- **Tarefas e reuniões:** quantas há em cada status. A barra dá a proporção; clique num status para ver a lista. O botão à direita abre a janela **Status**.
- **Projetos:** quantos estão com problema, quantos vale olhar e quantos estão em dia (clique para ver a lista). Abaixo, os que precisam de atenção, os de prazo vencido há mais tempo primeiro, com a frase principal da leitura do cronograma; **+N** diz quantas outras há, na dica e no painel lateral. Dentro de um projeto, o cartão mostra as atividades dele.
- **Parados:** o que já começou (Fazendo, Bloqueado ou um status seu em aberto) e não teve nenhuma alteração há 10 dias ou mais. A data ao lado é a da última alteração, de qualquer tipo. Uma atividade não está parada se algo dentro dela mudou. Reuniões não entram.
- **Feitos nos últimos 7 dias:** o mais recente primeiro. Só entra o que foi marcado como feito depois que o plugin passou a guardar essa data.
- **Hoje, Atrasados, Próximos 7 dias, Fazendo e Sem prazo:** um item pode estar em mais de um. Hoje e Próximos 7 dias mostram o que começa ou termina no período. Sem prazo traz o que não tem fim: primeiro o que já tem início, com essa data ao lado, e depois o que não tem data nenhuma.

Clique numa linha para editar no painel lateral; o botão direito traz as ações. Cada cartão mostra até 6 linhas, e **Mais N** abre a lista inteira. **+ Adicionar** (nas bases e no hub, **New**) abre uma janela com nome, tipo, onde fica, status, datas e descrição; só o nome é obrigatório, e Enter cria.

### Status

A janela **Status** abre pelo Início, pelo **⋯** de uma coluna do Quadro (**Gerenciar status…**) e pelas configurações do plugin. Os seis de fábrica só aparecem ali; nos seus, dá para:

- **Criar:** vira também uma coluna do Quadro do hub.
- **Renomear:** troca em todos os itens e nas visualizações do hub (colunas e filtros). `Cmd+Z` nos itens traz o nome antigo de volta. Blocos `items` e bases dentro de notas que citam o nome antigo precisam ser acertados à mão.
- **Cor:** vale em todas as visualizações.
- **Conta como:** **Em aberto** ou **Feito**. Feito entra no andamento e não atrasa.
- **Excluir:** só quando nenhum item usa.

## 5. Apagar o teste

Abra o hub (ícone na barra lateral, ou `Cmd+P` → **Work Items: Abrir hub de projetos**) → visualização **Tabela** → **⋯** na linha do projeto → **Excluir projeto e itens…**. O aviso diz quantos itens vão junto, e depois dá para desfazer. A nota não é apagada.

## 6. Onde ficam os dados

Num arquivo só, `items.jsonl`, na pasta do plugin (`.obsidian/plugins/work-items/`). Ele não aparece no Obsidian: criar, ver e mudar é pelo plugin.

- **Desinstalar o plugin apaga os dados**, porque o Obsidian apaga a pasta inteira. Antes, copie o `items.jsonl` para outro lugar. Desativar ou atualizar não apaga nada.
- Quem usava a pasta `_data` (ou outra escolhida nas configurações) não precisa fazer nada: na primeira vez, o plugin copia o arquivo para a pasta dele e avisa. O antigo deixa de ser usado e pode ser apagado.

## 7. Usar em mais de um aparelho

O **Obsidian Sync não leva o `items.jsonl`**: da pasta de um plugin, ele só sincroniza os arquivos do próprio plugin e as configurações. Para ter os itens nos dois aparelhos, a sincronização precisa levar a pasta `.obsidian` inteira.

O plugin não sincroniza, mas convive com a sincronização do vault: se o arquivo mudou por fora, as mudanças são juntadas às suas ao gravar. Se os dois lados mudaram o mesmo campo do mesmo item, vale a edição mais recente. Um ⚠ na linha indica pai ausente ou ciclo de pais: mova o item para corrigir.

---

## Hub de projetos

Ícone na barra lateral, ou `Cmd+P` → **Work Items: Abrir hub de projetos**. Abre todos os itens numa aba, sem criar arquivo; se ela já estiver aberta, vai até ela. É a mesma tela de uma base de itens: o que a próxima seção diz sobre visualizações, filtros, ordem e colunas vale aqui. O que você mudar fica guardado, e o hub reabre na última visualização usada.

Na barra, dois botões escolhem o que ver:

- **Projeto:** mostra um projeto só, com tudo o que está dentro dele. Vale para todas as visualizações, até você voltar a **Todos os projetos**. Os pausados, feitos e cancelados ficam no fim da lista, e **Sem projeto** traz os itens soltos. O que você criar com um projeto escolhido nasce nele.
- **Contagem** ("192 results", ao lado de Projeto): clique para ver quantos são projetos, atividades, reuniões e tarefas, e marque o que mostrar. O número de um tipo desmarcado continua ali. Com algum desmarcado, a contagem fica colorida. Cada visualização guarda a sua escolha: o Quadro pode ter só tarefas e a Tabela, tudo. No Início há só os números. Limitar, copiar e exportar continuam no mesmo lugar.

Os dois se somam ao **Filter**: com um projeto escolhido e o filtro em "Fazendo", aparece o que está em andamento naquele projeto. Se o filtro pedir outro projeto, não sobra nada, e a barra avisa que é o Filter que está escondendo tudo.

O seletor com o nome da visualização tem duas partes:

- **Em cima, as fixas:** Início, Tabela, Cronograma, Calendário e Quadro. Começam sem filtro nenhum. Dá para filtrar, ordenar e configurar, mas não trocar o layout, duplicar, excluir nem mudar de lugar. O Início não tem configuração, filtro nem busca: na barra dele ficam só o **Projeto**, a contagem e o **New**.
- **Abaixo da linha, as suas:** o que você criar em **Add view**, com o layout e os filtros que quiser. Dá para arrastar pelo ícone para reordenar, duplicar e excluir.

As mesmas visualizações podem aparecer como **abas**, acima da barra: `Cmd+P` → **Work Items: Hub: alternar entre abas e seletor**, ou a opção **Visualizações do hub** nas configurações do plugin. A seta na aba aberta (ou o botão direito em qualquer uma, menos o Início) abre a configuração, o **+** cria e as suas podem ser arrastadas. Com o Bases desligado, só dá para trocar de aba.

A tela é a do Bases. Com ele desligado, Início, Quadro, Cronograma e Calendário continuam funcionando no hub; as tabelas e os botões da barra (busca, filtro, ordem…) dão lugar a um aviso com o botão **Ligar o Bases**, que traz tudo de volta na hora. Enquanto isso, ordem escolhida e filtros além de `==` e `!=` não valem. Blocos `base` dentro de notas só funcionam com o Bases ligado; os blocos `items` funcionam sempre.

O hub anterior continua disponível: ícone **Hub antigo**, ou `Cmd+P` → **Work Items: Abrir hub antigo**.

## Itens no Bases (experimental)

A tabela original do Bases, com os seus itens no lugar das notas, e mais início, quadro, calendário e Gantt. Não substitui nada: os blocos `items` e o hub antigo continuam iguais. Precisa do Bases ligado (Obsidian 1.10 ou mais novo; testado no 1.16).

- **Criar:** `Cmd+P` → **Work Items: Criar arquivo .base de itens**. Para pôr numa nota de projeto só o que é dele: **Work Items: Inserir base com os itens deste projeto**.
- **Separada das outras bases:** uma base de itens só oferece as visualizações de itens (Tabela, Início, Quadro, Calendário e Gantt), e as bases de notas não mostram nada do plugin. Por isso a base de itens nasce pelos comandos acima.
- **Trocar de visualização:** pelo seletor com o nome dela, à esquerda da contagem. Ali também se cria, configura e reordena. Numa nota, a base reabre na última usada.
- **Início, calendário e Gantt:** funcionam como nos blocos `items`, com o filtro e a busca do Bases. As opções ficam na configuração da visualização: escala e itens sem data (Gantt), data usada (calendário). Início, quadro e calendário escondem o que está dentro de projeto pausado ou cancelado, então podem mostrar menos do que a contagem do Bases.
- **Calendário:** no hub, começa só com reuniões e tarefas, porque projetos e atividades tomariam uma linha de cada dia; mude na contagem de resultados, na barra. Numa aba própria, ele rola sem parar de um mês para o outro: o título mostra o mês que está no meio da tela, e os dias dos outros ficam apagados. As setas deslizam até o começo do mês, e **Hoje** volta. Arrastar um item até a borda de cima ou de baixo rola junto, para levá-lo a outro mês. São cinco semanas por tela, com quantos itens couberem; o **+N** abre a lista do dia. Dentro de uma nota, o calendário mostra um mês por vez, trocado pelas setas. Com projetos e atividades à vista, a barra deles mostra a diferença para o planejado, como no Cronograma: folga apagada, estouro listrado em vermelho, contorno tracejado em quem não tem as duas datas. Isso vale com **Posicionar por** em "Início até fim", que é o padrão.
- **Cor por** (configuração do Calendário e do Cronograma): em **Status**, a barra tem a cor do status. Em **Projeto**, tem a cor escolhida na bolinha ao lado do nome, na página do projeto, forte no projeto, média na atividade e clara em tarefa e reunião, e a folga vira só um contorno. O status não aparece na barra: está na dica, ao passar o mouse, e na coluna **Status** da tabela. Projeto sem cor e item solto ficam em cinza.
- **Quadro** (no hub e nas bases de itens; o dos blocos `items` é mais simples, só por status):
  - **Colunas e faixas:** ficam juntas no menu **Group**, em duas partes.
  - **Colunas:** começam pelos status; dá para trocar por projeto ou tipo. A lixeira volta aos status. Na lista do menu, desmarque as que não quer ver e arraste para mudar a ordem (Obsidian 1.14.3 ou mais novo).
  - **Novo status:** com as colunas por status, fica no fim da lista do menu. O status criado vale no plugin inteiro: seletores, filtros, cores e todas as visualizações. Nasce roxo e em aberto; mude na janela **Status**. Aparece depois de Bloqueado; arraste na lista para mudar. Em outros quadros por colunas que você já tenha, entra em **Colunas ocultas**. Para excluir, **⋯** no título da coluna → **Excluir status**: só dá quando nenhum item o usa.
  - **Ordem das colunas:** arraste pelo título; a linha mostra de que lado ela entra. Dá também pela lista do menu Group ou pelo **⋯** da coluna.
  - **O que aparece:** no hub, começa com tarefas e reuniões; projetos e atividades entram pela contagem de resultados, na barra.
  - **Colunas ocultas:** ficam listadas no fim do quadro, com a quantidade de itens. Dá para soltar um cartão nelas sem trazê-las de volta; o olho as mostra de novo.
  - **⋯ no título da coluna:** recolher (vira uma tira estreita, que abre ao receber um cartão), ocultar e abrir a escolha de colunas e faixas. O **+** ao lado adiciona ali.
  - **Colunas vazias:** ficam recolhidas e abrem quando recebem um item. Sem nenhum item no quadro, só **A fazer** fica aberta. Clique numa vazia para abri-la; isso vale só enquanto você está ali. A coluna que você mesmo recolhe continua assim, mesmo com itens, até você a abrir ou soltar um nela.
  - **Rolagem:** numa aba própria, cada coluna ocupa a altura da tela e rola sozinha, com o título sempre à vista. Dentro de uma nota, o quadro tem a altura que precisar.
  - **Arrastar:** por status, muda o status. Por projeto, leva o item para a raiz do outro projeto, mesmo que ele estivesse dentro de uma atividade. Por tipo, muda o tipo, se couber no lugar em que o item está. Durante o arraste, as colunas que não aceitam o cartão ficam apagadas, e um espaço tracejado mostra onde ele vai cair.
  - **Ordem dentro da coluna:** por data de início, até você arrastar. Em **Feito**, o concluído por último vem no alto (nos concluídos antes desta versão, vale a data de fim). O cartão fica onde foi solto, e os que têm posição vêm antes dos que não têm. No **⋯** do cartão há **Levar ao alto da coluna**; no da coluna, **Voltar à ordem por data**. Essa posição é só deste quadro: não muda a árvore nem o Cronograma. Com um **Sort** escolhido, vale ele, e arrastar só troca de coluna.
  - **Faixas:** dividem o quadro na horizontal, por projeto, tipo ou status; começam em **Nenhuma**. O que está nas colunas não aparece nas faixas. Se você escolher nas colunas o que está nas faixas, os dois trocam de lugar. Clique no título de uma faixa para recolher; soltar um cartão em outra muda também o que ela representa. Com o Bases desligado, vale a última escolha.
  - **Cartão:** clique em qualquer parte dele (ou Enter) abre o painel. Os botões de criar nota e de ações aparecem ao passar o mouse; no toque, ficam sempre à vista. Quem tem nota mostra o ícone dela, que a abre. A data é curta ("4 → 13 jan"), com hoje, ontem e amanhã por extenso, e fica vermelha no atraso; a completa está na dica. Projeto e atividade mostram o andamento, e a corrente traz de quantos itens não terminados ele depende. O caminho não repete o projeto quando ele já é a coluna, a faixa ou o projeto aberto.
  - **Cor por** (configuração da visualização): a borda do cartão tem a cor do **Projeto** (padrão), escolhida no painel dele, ou a do **Status**, que só aparece quando ele não está nas colunas nem nas faixas.
  - **Largura das colunas:** na configuração da visualização, vale para todas.
- **Gantt (Cronograma):** à esquerda, a mesma tabela, com o que ela faz: editar nas células, arrastar, agrupar, recolher. Só as caixas de seleção não aparecem: para mexer em vários itens de uma vez, use a Tabela. À direita, as datas das mesmas linhas, com as barras e as dependências. Os dois lados rolam juntos para baixo, e cada um rola sozinho para o lado.
  - **Properties** cria colunas na tabela. Começa só com o nome.
  - **Botões da linha** (nota, adicionar dentro e **⋯**): ficam no fim da coluna do nome, aqui e na tabela. A setinha de abrir no painel fica ao lado do nome. Com a coluna estreita, ela se junta aos outros, e todos só aparecem ao passar o mouse, menos o da nota que já existe.
  - **Espaço de cada lado:** arraste a divisória entre os dois; dois cliques nela voltam ao automático, em que a tabela ocupa o que as colunas pedem e as datas ficam com pelo menos um terço. O que sobrar no lado da tabela fica com a coluna do nome. As larguras das colunas se ajustam no cabeçalho, como na tabela, e cada visualização guarda as suas.
  - **Só as datas:** o botão no canto esquerdo do cabeçalho esconde a tabela e a traz de volta; ao lado dele fica o de abrir e recolher tudo. Os nomes passam para as barras, com a seta de abrir e recolher e o ícone do tipo: começam sempre no começo dela e, se não couberem, seguem além da ponta. Para o nome ser lido em qualquer ponto, as barras ficam num tom mais suave. Se a barra está fora da tela, o nome fica na borda, com uma seta para o lado dela. Clique na barra para abrir o item. **New** traz a tabela de volta, porque é nela que se escreve. Cada visualização guarda a sua escolha, que também está na configuração, em **Mostrar a tabela**.
  - **Prazo e planejado:** as datas do projeto (ou da atividade, ou de uma tarefa com subitens) são as que você põe. O plugin compara com o que está dentro, do primeiro ao último dia das tarefas e reuniões de todos os níveis, sem as canceladas, e não grava nada. Na barra, a parte apagada é folga: prazo sem nada planejado. O trecho listrado em vermelho é o que passa do prazo ou começa antes dele. Sem as duas datas, o contorno tracejado mostra o período planejado. Ao lado da barra aparece quantos itens ainda não feitos estão **sem data**: com eles, a folga pode ser menor do que parece. Passe o mouse na barra para ver as datas e os dias. A conta usa tudo o que está dentro, mesmo o que o filtro esconde.
  - **Mudar a posição pela barra:** puxe-a para cima ou para baixo, com a tabela aberta ou fechada. Vale também para o nome e para a linha sem data. As regras são as da alça: entre duas linhas muda a ordem, no meio de uma linha entra nela, e junto do cursor aparece onde vai cair. Para o lado, a barra muda de data; o que conta é para onde você puxa primeiro. Com ordenação ou agrupamento não dá para mudar a posição. No toque, use a alça, com a tabela aberta.
  - **Dias livres no eixo:** antes do primeiro item e depois do último há sempre uma semana livre (um mês, na escala de meses; três dias, na de dias), para puxar as barras. As linhas vão até a borda do painel e acompanham a largura da janela e dos painéis laterais.
  - **Itens sem data ocultos:** a quantidade aparece ao lado do **New**.
  - No hub com o Bases desligado, só o nome aparece ao lado das datas.
- **Row height** (na configuração da tabela e do Gantt): nas linhas mais altas, nomes e textos longos quebram em mais linhas. Tudo fica centralizado na altura da linha, inclusive a barra das datas, que cresce um pouco junto.
- **Abrir e fechar todos os grupos:** na tabela e no Gantt, pelo ícone do cabeçalho que vem antes do dos itens. No quadro, as faixas têm **Recolher todas as faixas** no **⋯** de qualquer coluna.
- **Properties no quadro:** escolhe o que o cartão mostra além do nome. Começa com caminho, início e fim.
- **Botões apagados:** ficam no lugar, mas inativos, quando não mudam nada na visualização aberta: **Sort**, **Group** e **Properties** no calendário e no início. Passe o mouse para ver o motivo.
- **Colunas calculadas** (em **Properties**, na tabela e no Gantt, com o ícone de fórmula): **Andamento**, **Início previsto**, **Fim previsto**, **Folga** e **Itens sem data**. O plugin refaz a conta sozinho a cada mudança no que está dentro; não há o que preencher. A folga vai do fim previsto ao fim do item, em dias corridos, e fica negativa quando passa do prazo: para ver só os que estouraram, **Filter** → **Folga** → **<** → 0. Ficam vazias em reuniões e em quem não tem nada dentro.
- **Ordenar, agrupar, filtrar, buscar e escolher colunas:** pela barra do próprio Bases. As listas trazem as propriedades dos itens, e o filtro sugere os valores que existem: para ver um projeto só, **Filter** → **Projeto** → **is** → o nome dele. Vem o projeto com tudo o que está dentro. No filtro escrito à mão (`</>`), use os nomes que aparecem na tela: `status == "Fazendo"`, `type == "Tarefa"`. Também há `project`, `parent`, `path`, `depends`, `description`, `category`, `item_id`, `project_id`, `progress`, `planned_start`, `planned_end`, `slack` e `undated`.
- **Editar:** título e datas na célula; status e tipo abrem um menu. `Cmd+Z` desfaz (ver "Desfazer", acima).
- **Na linha:** alça para arrastar (⋮⋮, sempre à vista), caixa de seleção, seta de recolher, painel e, no fim, nota, adicionar dentro e **⋯**. No cabeçalho, selecionar tudo e recolher tudo. Com itens marcados, o rodapé muda o status, move ou exclui. **Tab** e **Shift+Tab** no nome mudam o recuo. Levar o último item de um grupo reto para baixo tira ele do grupo. Arrastar só funciona sem ordem nem grupo escolhidos.
- **New**, em cima e logo abaixo da tabela, cria um item, não uma nota. No Gantt também.
- **Leitura do cronograma:** no painel lateral, no quadro **Cronograma** (no hub, na propriedade **Avisos**), o que ele mostra, escrito, do mais urgente ao que é só informação. Clique num nome citado para abrir aquele item. Nada disso é gravado. Aparece só o que se aplica:
  - **Prazo:** folga, sem folga, quanto o planejado passa do prazo e por causa de qual item, começo antes do início marcado, sem prazo, prazo vencido.
  - **Buracos e acúmulo:** uma semana ou mais sem nada marcado, de hoje em diante; metade ou mais do que falta terminando na última semana.
  - **Atrasos e bloqueios dentro:** atrasados, bloqueados, os que já deviam ter começado e os sem data.
  - **Dependências:** começa antes de terminar o que vem antes, ou depende de algo atrasado.
  - **Ritmo:** quanto do prazo passou e quanto está feito, quando a diferença é de 20 pontos ou mais (a partir de 4 itens).
  - **Fechamento:** tudo dentro está feito, ou o item está como feito e ainda há algo em aberto.
  - Item pausado ou cancelado não tem leitura.
- **Itens dentro do hub** (em teste): por padrão, clicar num item no hub abre o painel lateral. Em **Configurações** → **Itens clicados no hub** → **No próprio hub**, ou por `Cmd+P` → **Work Items: Hub: alternar entre abrir os itens nele e no painel lateral**, a mesma página abre no lugar das visualizações. A aba ganha o nome do item, e o caminho no cabeçalho dela, como o das notas, volta ao projeto ou ao **Hub de projetos**, que continua como estava, e as setas de voltar e avançar da aba passam pelos itens. Nos blocos das notas e nas bases, o clique continua abrindo o painel.
- **Explorador de projetos** (em teste): os itens como pastas e notas, na barra da esquerda. Abre por `Cmd+P` → **Work Items: Abrir explorador de projetos** e fica entre as abas dela.
  - Clique num item para abrir a página dele no hub (Cmd/Ctrl ou botão do meio: em outra aba) e na seta para ver o que há dentro. O item aberto fica marcado, e o que o contém se abre sozinho.
  - **Criar:** os botões do alto criam um projeto ou uma tarefa sem projeto. Para criar dentro de um item, botão direito nele → **Nova atividade**, **Nova tarefa** ou **Nova reunião** (hoje, das 09:00 às 10:00). Escreva o nome e Enter: a página dele abre.
  - **Renomear:** F2 ou botão direito. O menu traz também as outras ações do item.
  - **Mover:** arraste para cima de outro item, ou para o espaço vazio para tirar de dentro de tudo. Parar em cima de um item recolhido o abre. A ordem entre irmãos não muda por aqui.
  - **Vários de uma vez:** Alt+clique (Option no Mac) escolhe um a um e Shift+clique escolhe até ali. Arraste qualquer um deles para levar todos, ou use o botão direito para mover ou excluir. Esc desfaz a seleção.
  - Feitos e cancelados ficam apagados; o olho do alto os esconde. ↑ ↓ trocam de linha, ← → recolhem e abrem.
- **Painel de projetos:** a tela inicial do painel lateral. Abre por `Cmd+P` → **Work Items: Abrir painel de projetos** ou por **Projetos**, no começo do caminho de qualquer item.
  - **Projetos** traz os que estão em aberto, e **Sem projeto**, os itens soltos. Clique no nome para abrir (com os itens abrindo no hub, vem a árvore do projeto) e na seta para ver o que há dentro; o botão ao lado do nome do grupo expande ou recolhe tudo. Os pausados, feitos e cancelados ficam recolhidos no fim de cada grupo.
  - **+ Novo projeto:** escreva o nome e Enter; o projeto abre ali mesmo, para pôr datas, atividades e tarefas. Ele nasce sem nota; para ter uma, use **Criar nota** ou, se ela já existe, **Vincular nota…**.
  - **Árvore de um projeto:** na página do projeto no hub, o botão ao lado do **⋯**, no cabeçalho da aba, a mostra no painel. (O **⋯** traz as ações do item aberto e, sem nenhum, o painel de projetos e os status. Com o cabeçalho das abas escondido no Obsidian, os dois ficam ao lado do nome.) Clique num item para abri-lo no hub: o painel fica onde está, com a linha dele marcada. Clique no nome do projeto para abrir a página dele, e em **Projetos**, no alto, para ver todos. Os itens só abrem no hub com **Itens clicados no hub** em **No próprio hub**, nas configurações do plugin.
  - **+ Tarefa**, em **Sem projeto**, cria uma tarefa solta, e Enter deixa o campo pronto para outra. Esc descarta.
- **O que há dentro, no painel:** em qualquer item, embaixo dos campos e dos botões, ficam em abas as visualizações (Tabela, Cronograma, Calendário, Quadro e as que você criar ali), só com o que está dentro dele. Num projeto, a linha dele também aparece. O que for criado nelas nasce no item aberto: numa tarefa sem nada dentro, **New** cria a primeira subtarefa. O Início não aparece.
  - **Propriedades**, **Cronograma** (os avisos) e **Itens** se recolhem pelo título, para dar lugar à visualização. Recolhidas, as propriedades mostram só o status e as datas, e o Cronograma, quantos avisos há; a cor dele é a do mais urgente. Ficam assim em todos os itens, e ao reabrir o Obsidian.
  - No espaço do hub, em cima ficam só as **Propriedades** e as **Notas**, com os botões da nota do item na mesma linha, à vista só com as Notas abertas. Os dois seguem a largura de leitura das notas (**Readable line length**, nas configurações do Obsidian).
  - **Notas** e **Visualizações** se recolhem como as **Propriedades**: clique no título ou, com ele em foco, Enter. Ficam assim em todos os itens, neste aparelho. Os três títulos ficam na coluna do texto; as visualizações, embaixo do delas, ocupam a largura toda, com a margem que o Obsidian (ou o tema) dá às notas.
  - No espaço do hub, um item sem nada dentro abre só como nota: título, propriedades e notas. **Mostrar visualizações**, no fim das notas, põe as abas na tela, na última usada, para criar o que vai dentro dele. Com algo dentro, elas aparecem sozinhas. O × no fim da linha das abas as esconde em qualquer item, e o botão diz quantos itens há ali. A escolha fica guardada por item, neste aparelho.
  - No espaço do hub, os avisos do cronograma, do item e do que está dentro dele, são a última propriedade, **Avisos**, um por linha, do mais urgente ao que é só informação. Clique num nome citado para abrir o item. Sem avisos, ela não aparece. Com as propriedades recolhidas, o problema mais urgente fica ao lado do título.
  - São independentes das do hub: filtro, tipos mostrados, colunas, agrupamento e visualizações novas mudam só no painel, e valem ali para todos os itens. Só os status são os mesmos nos dois.
  - Clicar num item abre os campos dele; o caminho volta para onde você estava. O próximo item abre na última aba usada.
- **Largura do painel:** arraste a borda com ele à vista, e ele volta a abrir nessa largura, neste aparelho. As outras abas da barra lateral (outline, backlinks…) continuam com a delas.
- **Propriedades:** têm a aparência e o teclado das propriedades de uma nota. Com uma linha em foco, ↑ e ↓ trocam de linha, Enter entra no valor e Esc volta. As datas usam o campo do Obsidian, no formato de data dele, com o atalho para a nota do dia (se as notas diárias estiverem ligadas), e gravam ao sair do campo. Em **Depende de**, clique no nome para abrir o item, no × para tirar e no + ou no espaço vazio para adicionar.
- **Título e descrição:** no painel do item (seta ao lado do nome). O título fica no topo, e Enter grava. Acima dele, o caminho até o item, a partir de **Projetos**: clique num nome para abri-lo ali mesmo. Abaixo dos campos, a **leitura do cronograma**: frases que mudam sozinhas com os itens (ver abaixo). Acima da descrição, **Itens** traz a árvore do que está dentro dele, com andamento e data; a cor do ícone é o status. Clique no nome para abrir o item e na seta para recolher (ou ← e → no teclado). Até 30 itens a árvore abre inteira; acima disso, só os dois primeiros níveis. A descrição é um editor Markdown como o das notas. Grava ao sair do campo.

---

## Snippets (opcional): sua própria visão em qualquer nota

`Cmd+P` → **Work Items: Inserir bloco items** cola um bloco mínimo. Exemplos:

Tudo o que está em aberto no vault, por data:

````markdown
```items
view: table
scope: all
status: [todo, doing, blocked]
sort: start
columns: [title, type, status, start, end, path]
```
````

Quadro de tarefas de um projeto específico (pelo id, visto no frontmatter da nota dele):

````markdown
```items
view: kanban
scope: prj-mudanca-de-apartamento
types: [task]
```
````

Várias abas num bloco só:

````markdown
```items
scope: all
views: [table, kanban, gantt, calendar]
```
````

Painel de campos do item no topo da nota (precisa de `item_id` no frontmatter; as notas de atividade, reunião e tarefa já vêm com ele, as de projeto não):

````markdown
```item
```
````

### Chaves do bloco `items`

| Chave | Valores | Padrão |
|---|---|---|
| `view` | `table`, `kanban`, `tree`, `calendar`, `gantt`, `dashboard` | `table` |
| `views` | lista de views ou de `{name, view, ...chaves}` (abas) | — |
| `scope` | `this` (item da nota), `all`, ou um id | `this` |
| `include_self` | `true`/`false` (mostra o próprio item do escopo) | `false` |
| `types` | `[project, activity, meeting, task]` | todos |
| `status` | `[todo, doing, blocked, paused, done, cancelled]`, ou o nome de um status criado por você | todos menos `cancelled` |
| `category` | categorias de projeto (traz tudo dentro dele) | — |
| `unassigned` | `true`/`false` (só itens fora de projeto) | `false` |
| `depth` | níveis abaixo do escopo (`0` = todos) | `0` |
| `sort` | `tree`, `start`, `end`, `title`, `created`, `updated` (ordem inicial; o cabeçalho da tabela pode mudar) | `tree` |
| `columns` | `title`, `type`, `status`, `start`, `end`, `path`, `note`, `parent`, `depends`, `category` | `title, status, start, end, path` |
| `new_type` | tipo sugerido por "+ Adicionar" | `task` |
| `zoom` (Gantt) | `day`, `week`, `month` | `week` |
| `show_undated` (Gantt) | `true`/`false` | `true` |
| `mode` (Calendário) | `day`, `days`, `week`, `month`, `year`, `list`; o que for escolhido no cabeçalho vale no lugar | `month` |
| `days` (Calendário) | quantos dias o modo `days` mostra, de 2 a 10 | `3` |
| `weekends` (Calendário) | `true`, `false`: sábado e domingo, nos modos de vários dias e no mês | `true` |
| `week_numbers` (Calendário) | `true`, `false` | `false` |
| `date_field` (Calendário) | `start`, `end`, `span` | `span` |
| `color_by` (Calendário e Gantt) | `status`, `project` | `status` |
| `width` | `readable`, `full` (largura do painel) | `readable` |

`view` e `views` juntos dão erro. Erro de configuração aparece dentro do bloco, em vez de quebrar a nota.

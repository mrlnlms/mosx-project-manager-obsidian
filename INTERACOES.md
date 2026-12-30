# Interações

O que cada tela mostra e como responde, sem depender de design system nem de plataforma. Serve de base para implementar o mesmo produto em outro lugar, como o app do Google Drive.

## Como usar este documento

**O que ele fixa:** a informação de cada tela, o que cada gesto muda nos dados, quando um gesto é recusado e como a pessoa fica sabendo.

**O que ele deixa livre:** cores, componentes, ícones, espaçamento, animação e onde os botões ficam. "Destacado", "apagado", "aviso" e "tracejado" dizem que a diferença precisa ser percebida; o desenho é de quem implementa.

Cada regra tem um código (`T4`, `CR7`), para citar em tarefa, teste ou conversa. Os números são os usados no plugin do Obsidian e já foram ajustados no uso.

**Em teste** marca o que ainda pode mudar ou sair.

### Vocabulário

| Termo | O que é |
|---|---|
| **Item** | projeto, atividade, reunião ou tarefa |
| **Pai**, **dentro** | a hierarquia: um item fica dentro de outro |
| **Detalhe** | onde se vê e edita um item inteiro: painel, página ou janela, conforme a plataforma |
| **Recorte** | os itens que a tela está mostrando: tudo, um projeto, ou o que há dentro de um item |
| **Rascunho** | o campo aberto para criar um item, ainda não gravado |
| **Prévia** | o que aparece durante um gesto, antes de gravar |
| **Marcado** | o item ou a barra que recebe o teclado |
| **Documento** | o texto longo ligado a um item: nota no Obsidian, Google Doc no Drive |

---

## 1. Regras dos dados que toda tela respeita

### Hierarquia

- **R1.** Projeto não tem pai. Atividade só fica direto num projeto. Reunião e tarefa ficam dentro de qualquer item ou soltas.
- **R2.** Um item não vai para dentro de si mesmo nem de um descendente.
- **R3.** Arrastar ou recuar uma atividade para onde ela não cabe a transforma em tarefa, com aviso. "Mover para…" não converte: só lista lugares que servem.
- **R4.** Mover ou excluir um item leva tudo o que está dentro.
- **R5.** Item com pai ausente ou em ciclo aparece na raiz, com um sinal que explica o problema. Nunca some.
- **R6.** Trocar o tipo só oferece o que cabe no lugar. Item com atividade dentro só pode ser projeto. O que vira reunião ganha horário: o primeiro reservado ou, sem nenhum, das 09:00 às 10:00 no dia dele (ou hoje).

### Status

- **R7.** Seis de fábrica: A fazer, Fazendo, Bloqueado, Pausado, Feito e Cancelado. A pessoa pode criar outros, com cor e se contam como feito.
- **R8.** **Em aberto** é todo status que não conta como feito, não é Pausado nem Cancelado.
- **R9.** Mudar um status nunca muda o de outro item, por hierarquia nem por dependência.
- **R10.** O que está dentro de projeto pausado ou cancelado acompanha o projeto: sai do Início, do Quadro e do Calendário, e o status dele não muda. Dentro do próprio projeto, tudo aparece.

### Datas

- **R11.** Reunião tem início e fim com hora, obrigatórios. Os outros têm datas opcionais, sem hora. O início não passa do fim.
- **R12.** **Atrasado:** o fim é antes de hoje e o status está em aberto.
- **R13.** **Planejado:** do primeiro ao último dia das tarefas e reuniões dentro do item, em todos os níveis, sem as canceladas. É calculado e nunca gravado, e não preenche a data de ninguém. Reunião não tem planejado.
- **R14.** **Folga:** dias entre o fim do planejado e o fim do item. Negativa quando passa do prazo.
- **R15.** **Andamento:** feitos sobre o total, contando só tarefas e reuniões de dentro, em todos os níveis, sem as canceladas.
- **R16.** **Horário reservado** é um tempo separado para fazer uma tarefa. Ela pode ter vários, e eles não mudam início nem fim. Em tarefa sem início nem fim, os dias do horário contam no planejado.

### Dependência

- **R17.** "B depende de A": A precisa terminar antes de B começar. Não pode formar ciclo nem ligar um item ao que o contém ou ao que está dentro dele.
- **R18.** **Conflito:** B começa antes do dia em que A termina. É mostrado; nenhuma data é corrigida sozinha.

### Ordem

- **R19.** Entre irmãos: primeiro os que têm posição manual, por ela; depois por início, com os sem data no fim; depois por criação.
- **R20.** Dar data a um item não faz a linha pular enquanto a tela está aberta.

---

## 2. Comportamentos comuns

### Abrir e editar

- **C1.** Clicar num item em qualquer tela abre o detalhe. Na tabela, o clique numa célula edita, e o detalhe abre por um botão na linha.
- **C2.** Arrastar menos de 3 px conta como clique.
- **C3.** Editar é no próprio lugar ou no detalhe, sem janela por cima. Confirmação só para excluir.
- **C4.** Texto grava ao sair do campo ou com Enter. Esc volta ao valor anterior. Nome vazio não é gravado.
- **C5.** Data digitada só grava completa: com o ano pela metade, nada muda.
- **C6.** Uma atualização vinda de fora não redesenha o campo que a pessoa está editando nem interrompe um arraste. Espera terminar.

### Criar

- **C7.** Criar abre um rascunho no lugar em que o item vai ficar, já com o que o lugar diz: a coluna dá o status, o dia dá a data, a linha dá o pai.
- **C8.** Enter grava e deixa o campo aberto para outro. Sair do campo grava o que tem nome. Esc descarta.
- **C9.** Só o nome é obrigatório. O rascunho oferece os tipos que cabem ali, e sugere tarefa.
- **C10.** O item criado aparece mesmo que o filtro atual o escondesse, até o filtro mudar.

### Arrastar

- **C11.** Durante o arraste, a tela mostra onde o item vai cair e, com datas, quais serão. O que não aceita o item fica apagado ou não reage.
- **C12.** Perto da borda, a área rola sozinha.
- **C13.** Soltar fora de um lugar válido não muda nada.
- **C14.** No toque, arrastar em área que rola pede segurar uns 350 ms; antes disso o gesto é de rolagem.
- **C15.** Todo resultado de arraste também existe sem arrastar, por menu, campo ou teclado.

### Ações de um item

Num menu do item, em todas as telas: abrir; adicionar dentro; mover para…; adicionar dependência…; criar, vincular ou desvincular documento; excluir.

- **C16.** Excluir diz quantos itens vão junto. O documento ligado não é apagado.
- **C17.** Depois de excluir ou de apagar datas, um aviso oferece **Desfazer**.

### Desfazer

- **C18.** `Cmd/Ctrl+Z` desfaz a última ação e `Cmd/Ctrl+Shift+Z` refaz, com um aviso do que voltou. Até 100 ações, enquanto a tela estiver aberta.
- **C19.** Uma ação em vários itens volta de uma vez.
- **C20.** Desfazer volta só os campos daquela ação, e não passa por cima do que mudou depois.
- **C21.** Num campo de texto, desfaz a digitação. Criar e vincular documentos não se desfaz.

### Memória

- **C22.** Filtros, ordem, colunas, modo do calendário e escala ficam guardados por visualização.
- **C23.** O que está recolhido e as larguras ficam no aparelho.

---

## 3. Estrutura do app

- **E1.** As visualizações são **Início, Tabela, Cronograma, Calendário e Quadro**. As mesmas cinco servem para tudo, para um projeto e, menos o Início, para dentro de qualquer item.
- **E2.** Trocar de visualização mantém o projeto escolhido. O app reabre na última usada.
- **E3.** O caminho até o item aberto está sempre à vista, e cada nome dele é clicável. Voltar e avançar passam pelos itens abertos.
- **E4.** Além das cinco fixas, a pessoa pode criar visualizações próprias, com nome, tipo e filtros.

### Recorte e filtros

| | Controle | Comportamento |
|---|---|---|
| **F1** | Projeto | Um projeto, todos, ou sem projeto. Vale para todas as visualizações. O que for criado nasce no projeto escolhido. Parados e feitos ficam no fim da lista. |
| **F2** | Tipos | Quais dos quatro aparecem, com a contagem de cada um, inclusive dos desligados. Cada visualização guarda a sua escolha. |
| **F3** | Filtros | Por status, tipo, datas, texto e outros campos. Somam-se. |
| **F4** | Busca | Por trecho do nome. |

- **F5.** Por padrão, Tabela e Cronograma mostram todos os tipos; Quadro e Calendário, só tarefas e reuniões.
- **F6.** Filtro ligado precisa ser perceptível, e limpar tudo é uma ação só.
- **F7.** Em telas com hierarquia, o pai de um item encontrado aparece apagado, só para situar. Ele não entra na contagem nem em "selecionar tudo".
- **F8.** Se nada passa, a tela diz se não há itens ou se o filtro os esconde.

---

## 4. Início

**Responde:** o que precisa da minha atenção agora?

| Cartão | O que entra | Ordem |
|---|---|---|
| **Tarefas e reuniões** | quantas há em cada status, com a proporção | ordem dos status |
| **Projetos** | os em aberto; dentro de um projeto, as atividades | prazo vencido há mais tempo, depois os com mais avisos, depois por fim |
| **Hoje** | começa ou termina hoje, e não está atrasado | por data |
| **Atrasados** | ver R12 | o mais antigo primeiro |
| **Próximos 7 dias** | começa ou termina de amanhã a 7 dias, e não está em Hoje | por data |
| **Fazendo** | status Fazendo | por fim |
| **Parados** | já começou (em aberto, fora de A fazer) e nada mudou nele, nem dentro, há 10 dias ou mais; sem reuniões | o mais esquecido primeiro |
| **Sem prazo** | em aberto, sem fim | por início; os sem data no fim |
| **Feitos nos últimos 7 dias** | pelo dia em que foi concluído | o mais recente primeiro |

- **I1.** Um item pode estar em mais de um cartão. Projetos só entram no cartão deles, no de status não contam e podem estar em Feitos.
- **I2.** Cada cartão mostra até 6 linhas, e **Mais N** abre a lista inteira.
- **I3.** O cartão Projetos separa **com problema**, **vale olhar** e **em dia** (ver "Avisos", na seção 9), e mostra a frase principal de quem precisa de atenção.
- **I4.** Clicar num número abre a lista; clicar numa linha abre o detalhe.
- **I5.** Datas são relativas: "hoje 09:00", "amanhã", "há 3 dias", "qua 30/12".
- **I6.** Cartão vazio diz isso numa frase ("Nada atrasado.").
- **I7.** Criar pelo Início abre uma janela com nome, tipo, onde fica, status, datas e descrição: aqui não há um lugar que diga esses dados.

*O que fica do Início está em teste.*

---

## 5. Tabela

**Responde:** o que existe, e como está organizado? É a tela de editar muito, rápido.

**Mostra:** a árvore, uma linha por item. Colunas possíveis: nome, tipo, status, início, fim, caminho, pai, depende de, categoria e documento; calculadas, só de leitura: andamento, início e fim previstos, folga e itens sem data.

### Editar

- **T1.** Nome e datas editam na célula. Status e tipo abrem uma escolha.
- **T2.** Adicionar dentro de uma linha tem duas opções: no início ou no fim do que ela contém. Adicionar no alto ou no pé da tabela entra no começo ou no fim do recorte.
- **T3.** Recolher por linha, e recolher ou abrir tudo.

### Reorganizar

Arrasta-se por uma alça, para não disputar com a edição.

| | Gesto | Resultado |
|---|---|---|
| **T4** | Soltar no meio de uma linha | entra nela, no fim |
| **T5** | Soltar entre duas linhas | fica naquela posição |
| **T6** | Entre linhas, mover para os lados | escolhe o nível: à esquerda sai de dentro, à direita entra no de cima |
| **T7** | `Tab` no nome | entra no irmão de cima |
| **T8** | `Shift+Tab` no nome | sai um nível |
| **T9** | Arrastar uma linha selecionada | leva todas as selecionadas, na ordem da tela |

- **T10.** A prévia mostra posição e nível, e diz quando o lugar não serve.
- **T11.** Com ordenação por coluna ou agrupamento ligado, não se arrasta.

### Ordenar, filtrar e selecionar

- **T12.** Clicar no título da coluna: crescente, decrescente, normal. A ordem vale entre irmãos, e o item continua dentro do pai. Vazios ficam no fim.
- **T13.** Filtro por coluna: texto procura trecho, data aceita período, o resto é lista para marcar.
- **T14.** Selecionar: uma linha, um intervalo com `Shift`, ou tudo o que passa no filtro. A quantidade fica à vista, com as ações em lote: mudar status, mover e excluir.
- **T15.** O que sai do filtro sai da seleção: nada muda sem estar na tela.

---

## 6. Cronograma

**Responde:** cabe no prazo? O que depende de quê?

**Mostra:** a mesma árvore da tabela à esquerda e as datas à direita, uma linha por item, rolando juntas na vertical. Uma linha vertical marca hoje.

### O que cada item desenha

| Datas do item | Desenho |
|---|---|
| início e fim | barra do primeiro ao último dia, inclusive |
| só fim | um marco no dia |
| só início | um ponto no dia |
| nenhuma, com horário reservado | os dias do horário, em contorno |
| nenhuma | linha vazia, pronta para marcar |
| reunião | barra no dia em que começa |

**CR1.** Sobre a barra de quem contém outros itens, a comparação entre prazo e planejado:

| Trecho | Significado |
|---|---|
| **folga** | dentro do prazo, sem nada planejado |
| **estouro** | planejado antes do início ou depois do fim; é o que mais precisa chamar atenção |
| **só planejado** | o item não tem as duas datas; mostra o período do que está dentro |

- **CR2.** Ao lado, quantos itens de dentro não têm data: com eles, a folga pode ser menor do que parece.
- **CR3.** A conta usa tudo o que está dentro, mesmo o que o filtro esconde.

### Mudar datas

| | Gesto | Resultado |
|---|---|---|
| **CR4** | Arrastar o meio da barra | move início e fim, em dias inteiros |
| **CR5** | Arrastar uma ponta | muda só aquela data; não passa da outra |
| **CR6** | Reunião, por qualquer parte | muda de dia, com o mesmo horário |
| **CR7** | Clicar numa linha sem data | marca aquele dia |
| **CR8** | Arrastar numa linha sem data | marca o período, em qualquer direção |
| **CR9** | Clicar na linha de quem tem uma data só | completa o período a partir dela |
| **CR10** | `Delete` com a barra marcada | tira as datas; o item continua. Reunião recusa, com aviso |
| **CR11** | Puxar a barra para cima ou para baixo | muda a linha de lugar, com as regras T4 a T6. Vale a direção em que se puxou primeiro; não existe no toque |

- **CR12.** Durante o gesto, as datas novas ficam escritas junto da barra. Ao soltar, a barra fica marcada.
- **CR13.** Clicar na barra abre o detalhe.

### Dependências

- **CR14.** Uma seta liga o fim de A ao começo de B. Em conflito (R18), ela se destaca como problema.
- **CR15.** Da ponta da barra de A, arrastar até a linha de B: B passa a depender de A.
- **CR16.** Clicar na seta permite remover.
- **CR17.** Sem arrastar: "Adicionar dependência…" no menu, ou o campo "Depende de" no detalhe.

### Navegar

- **CR18.** Escala de dia, semana ou mês. Sobra espaço livre antes do primeiro item e depois do último (3 dias, 1 semana ou 1 mês), para puxar as barras.
- **CR19.** A divisão entre os dois lados se ajusta, e dá para esconder o da esquerda. Sem ele, os nomes vão para as barras e continuam legíveis: se a barra saiu da tela, o nome fica na borda, dizendo para que lado ela está.
- **CR20.** Dá para esconder os itens sem data. A quantidade escondida fica à vista.
- **CR21.** Cor por status ou por projeto.

---

## 7. Calendário

**Responde:** o que acontece quando?

**Modos:** Dia, 3 dias, Semana, Mês, Ano e Lista.

### Comum a todos

- **CA1.** O cabeçalho diz o período e tem anterior, próximo e **Hoje**. Clicar no período escolhe uma data. Trocar de modo mantém a data.
- **CA2.** Hoje é destacado. Sábado e domingo podem ser escondidos, e a semana começa no domingo ou na segunda.
- **CA3.** Teclas, fora de campos: `D`, `N` (3 dias), `S`, `M`, `A` e `L` trocam de modo; `J`/`K` ou as setas avançam e voltam; `H` vai para hoje; `G` escolhe a data.
- **CA4.** Os itens sem data ficam numa lista à parte, com a quantidade. Arrastar de lá para um dia dá a data.
- **CA5.** Posicionar por período inteiro (padrão), só pelo início ou só pelo fim.

### Mês

- **CA6.** Cada item é uma barra contínua do primeiro ao último dia, quebrada por semana, com sinal de que continua. Reunião mostra a hora.
- **CA7.** Ordem de cima para baixo: quem começa antes; no empate, o mais longo; depois projeto, atividade, reunião e tarefa. Feitos e cancelados vão para baixo de todos.
- **CA8.** O que não cabe vira **+N**, que abre a lista do dia.
- **CA9.** Numa tela própria, o mês rola sem parar, e o título acompanha o que está no meio. Embutido em outra página, mostra um mês por vez.

| | Gesto | Resultado |
|---|---|---|
| **CA10** | Clicar num dia | rascunho naquele dia |
| **CA11** | Arrastar a barra | muda de dia, com a mesma duração e a mesma hora |
| **CA12** | Arrastar uma ponta | estica ou encolhe; item de um dia ganha as duas datas |
| **CA13** | `Delete` com a barra marcada | tira as datas, e o item vai para a lista sem data |

### Dia, 3 dias e Semana

- **CA14.** Em cima, a faixa **dia todo**, com as barras do mês; embaixo, as horas, com reuniões e horários reservados. Reunião de 24 h ou mais fica na faixa.
- **CA15.** O que coincide fica lado a lado, e ocupa o espaço livre à direita.
- **CA16.** Horário reservado se distingue da reunião.

| | Gesto | Resultado |
|---|---|---|
| **CA17** | Clicar ou arrastar no vazio | rascunho de reunião ou tarefa com aquele horário, de 15 em 15 minutos |
| **CA18** | Arrastar um bloco | muda hora e dia, de 15 em 15 minutos |
| **CA19** | Arrastar a borda de cima ou de baixo | muda a duração; no mínimo 15 minutos |
| **CA20** | Tarefa da faixa ou da lista sem data para uma hora | reserva um horário, sem mudar o prazo |
| **CA21** | Horário reservado para a faixa, ou `Delete` | tira só aquele horário |
| **CA22** | Clicar no nome do dia | abre o modo Dia |

### Ano e Lista

- **CA23.** **Ano:** cada dia tem um tom pela quantidade de prazos e reuniões: 1, 2, 3 ou 4, 5 ou mais. Conta o dia do prazo (ou do início, se não há prazo), nunca o período inteiro. Clicar no dia ou no mês o abre.
- **CA24.** **Lista:** a partir da data, só os dias que têm algo. Em cada um: o que tem hora, os prazos e os inícios. O que só atravessa o dia não aparece.

---

## 8. Quadro

**Responde:** em que pé está cada coisa?

**Mostra:** um cartão por item, em colunas, com nome, tipo, caminho, data curta e, se houver, documento e de quantos itens não terminados ele depende. Projeto e atividade mostram o andamento. A data se destaca no atraso.

### Colunas e faixas

- **Q1.** As colunas são por **status** (padrão), **projeto** ou **tipo**.
- **Q2.** **Faixas** dividem o quadro na horizontal por outro desses três; começam desligadas. Escolher nas colunas o que está nas faixas troca os dois de lugar.
- **Q3.** Colunas podem ser reordenadas, recolhidas e ocultas. As ocultas ficam listadas com a quantidade, e aceitam cartões.
- **Q4.** Coluna vazia fica recolhida e abre ao receber um cartão. Sem nenhum item no quadro, só A fazer fica aberta. A que a pessoa recolheu continua assim até ela abrir ou soltar um cartão ali.
- **Q5.** Cada coluna rola sozinha, com título e quantidade à vista.
- **Q6.** Por status, dá para criar um status novo dali.

### Mover cartões

| | Soltar em outra coluna | Resultado |
|---|---|---|
| **Q7** | por status | muda o status |
| **Q8** | por projeto | leva para a raiz do outro projeto, mesmo que estivesse numa atividade |
| **Q9** | por tipo | muda o tipo, se couber no lugar |

- **Q10.** Soltar em outra faixa muda também o que ela representa.
- **Q11.** Um espaço reservado mostra onde o cartão vai cair.
- **Q12.** Sem arrastar: "Mover para coluna…" no menu do cartão.

### Ordem na coluna

- **Q13.** Por início, até alguém arrastar. Em **Feito**, o concluído por último fica no alto.
- **Q14.** O cartão fica onde foi solto. Os que têm posição vêm antes dos que não têm. Essa posição é só do Quadro: não muda a árvore.
- **Q15.** Dá para levar um cartão ao alto e voltar a coluna à ordem por data.
- **Q16.** Com uma ordenação escolhida, vale ela, e arrastar só troca de coluna.
- **Q17.** Criar numa coluna já dá ao item o que ela representa.

---

## 9. Detalhe do item

**Mostra, nesta ordem:** caminho, nome, propriedades, texto ou documento, e as visualizações do que há dentro.

- **D1.** Propriedades: tipo, status, categoria (só projeto), início, fim, horários (só tarefa) e depende de. A cor é só de projeto.
- **D2.** Propriedades, texto e visualizações se recolhem, e a escolha vale para todos os itens. Recolhidas, as propriedades ainda mostram status, datas e o aviso mais urgente.
- **D3.** Dentro do item funcionam Tabela, Cronograma, Calendário e Quadro, com todas as interações, só com o que está dentro dele. O que for criado ali nasce dentro dele.
- **D4.** A configuração dessas visualizações é separada da do app inteiro, e uma só para todos os itens. A última usada vale para o próximo item.
- **D5.** Item sem nada dentro mostra só propriedades e texto, com um jeito de pôr as visualizações na tela.
- **D6.** Adicionar horário sugere 1 hora a partir da próxima hora cheia, hoje ou no início da tarefa, sem coincidir com outro.
- **D7.** Item que não existe mais diz isso, em vez de mostrar uma tela vazia.

### Avisos

Frases calculadas, só de leitura, do mais urgente ao que é só informação. Os itens citados são clicáveis. Item pausado, cancelado ou dentro de um deles não tem avisos. Sem avisos, a área não aparece.

| Nível | Situação |
|---|---|
| **Problema** | prazo vencido · reunião que já passou e continua em aberto · planejado passa do prazo, e por causa de quem · itens atrasados dentro · começa antes de terminar o que vem antes · depende de algo atrasado |
| **Atenção** | devia ter começado e está em A fazer · planejado começa antes do início · itens sem data · itens bloqueados · itens que já deviam ter começado · ritmo abaixo do prazo · metade ou mais do que falta termina na última semana · está como feito com itens em aberto |
| **Bom** | tudo dentro está feito · folga de N dias · adiantado |
| **Informação** | sem folga · sem prazo · nada planejado dentro · nada planejado no começo · uma semana ou mais sem nada marcado |

- **D8.** Ritmo compara quanto do prazo passou com quanto está feito. Só aparece com 4 itens ou mais e diferença de 20 pontos ou mais.
- **D9.** O acúmulo na última semana só aparece com 4 itens ou mais pela frente e um período de 21 dias ou mais.
- **D10.** Quem tem um **problema** está "com problema" no Início; quem só tem **atenção**, "vale olhar"; os outros, "em dia".

---

## 10. Navegação lateral (em teste)

Duas listas com papéis diferentes. O que fica de cada uma ainda não foi decidido.

### Explorador: onde estão as coisas

- **X1.** Só a hierarquia: tipo e nome, sem datas nem andamento. Projetos primeiro, depois os itens soltos. Feitos e cancelados apagados, e dá para escondê-los; quem ainda tem algo por fazer dentro continua à vista.
- **X2.** Clicar no nome abre o detalhe; a seta só abre ou recolhe. O item aberto fica marcado, e o caminho até ele se abre quando ele muda.
- **X3.** No alto: novo projeto e nova tarefa sem projeto. Dentro de um item, pelo menu dele. Enter grava e abre o detalhe.
- **X4.** Renomear no lugar (`F2` ou menu).
- **X5.** Soltar em cima de um item põe dentro dele; no espaço vazio, tira de dentro de tudo. A ordem entre irmãos não muda por aqui.
- **X6.** Parar 750 ms em cima de um item recolhido durante o arraste o abre. Junto do cursor aparece o que está sendo levado e para onde.
- **X7.** `Alt`+clique seleciona um a um, `Shift`+clique até ali. Arrastar um leva todos; o menu da seleção move ou exclui.
- **X8.** Teclado: ↑ ↓ trocam de linha, ← → recolhem e abrem, Enter abre, Esc desfaz a seleção.
- **X9.** Sem nenhum item, a lista oferece por extenso criar um projeto ou uma tarefa.

### Painel de projetos: como estão as coisas

- **X10.** Projetos em aberto e itens sem projeto, com andamento e prazo. Parados, feitos e cancelados ficam recolhidos no fim de cada grupo.
- **X11.** Abrir um projeto mostra a árvore dele, com andamento e datas. Clicar num item o abre na área principal, e o painel continua no projeto, com o item marcado.

---

## 11. O que muda com a plataforma

Decisões que cada versão toma, sem mudar as regras acima.

| Assunto | O que precisa ser garantido |
|---|---|
| **Demora ao gravar** | A tela responde na hora e grava depois. Se a gravação falhar, a pessoa fica sabendo e nada do que ela fez some em silêncio. |
| **Mais de uma pessoa** | Edições em campos diferentes do mesmo item se somam. No mesmo campo, vale a mais recente. O que os outros mudam aparece sem recarregar. |
| **Desfazer com mais gente** | Só as próprias ações, e C20 vale em dobro: nunca desfazer o que outra pessoa mudou depois. |
| **Responsáveis** | Só existe onde há mais de uma pessoa. Vira coluna, filtro e linha no cartão; no Quadro, pode ser opção de coluna e de faixa. |
| **Documento** | Um por item. Criar, vincular e desvincular; excluir o item não o apaga. |
| **Tela pequena** | O detalhe ocupa a tela inteira. No Cronograma, só um lado por vez. No Quadro, colunas rolam para o lado. |
| **Toque** | O que só aparece com o ponteiro em cima precisa estar sempre à vista ou no menu. Vale C14. |
| **Teclado e leitor de tela** | Tudo o que se clica recebe foco, tem nome e responde a Enter. |

---

## 12. Situação do app do Google Drive

Retrato de 30/12/2026, feito pela leitura do código dele, sem abrir o app. Atualizar quando ele mudar.

| Tela | Já tem | Falta em relação a este documento |
|---|---|---|
| **Dados** | os quatro tipos, seis status, dependências, dia da conclusão e responsáveis | planejado e folga (R13, R14), horários (R16), status próprios (R7), cor de projeto, posição no Quadro (Q14) |
| **Comum** | rascunho no lugar, menu do item, "Mover para…", desfazer uma exclusão pelo aviso, gravação só do que mudou | desfazer e refazer (C18 a C21), apagar datas com `Delete` |
| **Filtros** | projeto, tipo e status, separados por visualização | projeto valendo para todas (F1), contagem por tipo (F2), visualizações próprias (E4) |
| **Início** | projetos com andamento, Hoje, Atrasados, Próximos 7 dias, Fazendo, Bloqueados e Sem data | contagem por status, Parados, Feitos nos últimos 7 dias, Sem prazo, projetos por urgência (I3) |
| **Tabela** | edição, arraste com nível, `Tab`, ordenação, filtro por coluna, seleção e ações em lote | colunas calculadas |
| **Cronograma** | barras, arraste, marcar datas, dependências e escalas | prazo e planejado (CR1 a CR3), puxar para mudar de lugar (CR11), esconder a lista (CR19), cor por projeto |
| **Calendário** | mês, com arraste, esticar e lista sem data | os outros cinco modos, teclas, rolagem contínua |
| **Quadro** | colunas por status, com arraste | tudo o mais da seção 8: projeto e tipo, faixas, recolher e ocultar, ordem na coluna |
| **Detalhe** | painel com campos, documento e a árvore do que há dentro | visualizações dentro do item (D3), avisos, página própria |
| **Navegação lateral** | não tem | seção 10, quando for decidida |

**Ordem que evita retrabalho:** primeiro os dados que as telas usam (planejado, horários, posição no Quadro, status próprios) e o desfazer, que precisa estar no caminho de toda mudança; depois Quadro, Cronograma e Calendário; por fim o detalhe com as visualizações dentro, que reaproveita as três.

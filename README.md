# Work Items

Gestão de projetos dentro do Obsidian: projetos, atividades, reuniões e tarefas, com tabela, quadro, calendário e cronograma, sem transformar cada tarefa numa nota.

![Criar um projeto no explorador, arrastar tarefas para dentro dele, marcar datas e dependências no cronograma, mover um cartão no quadro e ver tudo no calendário](docs/demo.gif)

> Em desenvolvimento, na versão 0.1.0. O nome é provisório, e algumas telas convivem com alternativas em teste.

## A ideia

Um item é um registro leve. Ele só vira nota quando você quer escrever sobre ele. Assim dá para ter centenas de tarefas sem encher o vault de arquivos, e o projeto que merece uma nota a tem, com os dados nas propriedades dela.

**Projeto → atividade → tarefa.** Atividade só existe dentro de projeto. Tarefa e reunião podem ficar em qualquer nível ou soltas, e tarefa pode ter subtarefas.

## O que dá para fazer

- **Ver os mesmos itens de vários jeitos:** Início, Tabela, Cronograma (Gantt), Calendário e Quadro, todos editáveis no próprio lugar.
- **Comparar prazo e planejado:** o cronograma mostra a folga e o que passa do prazo, calculados a partir das tarefas, e diz em frases o que merece atenção.
- **Arrastar:** barras para mudar datas, cartões para mudar status, linhas para reorganizar, setas para criar dependências.
- **Reservar horário para uma tarefa** no calendário, sem mexer no prazo dela.
- **Criar os seus status,** com cor e se contam como feito.
- **Desfazer** com `Cmd+Z` ou `Ctrl+Z` o que foi feito nos itens.
- **Pôr as visualizações em qualquer nota,** com um bloco `items` ou uma base.

![Página de um projeto: propriedades, avisos do cronograma e o Gantt com o que há dentro dele](docs/projeto.png)

## Casos de uso

### Organizar, como pastas e notas

O **explorador**, à esquerda, tem só os nomes. É onde se cria, renomeia e muda as coisas de lugar. Arraste vários de uma vez, pare em cima do que está fechado para abrir, e esconda o que já foi feito.

![No explorador: criar uma atividade dentro de um projeto, renomear, arrastar três tarefas para dentro dela e esconder os itens feitos](docs/explorador.gif)

### Acompanhar vários projetos

O **painel**, à direita, tem os detalhes: quanto já foi feito, os próximos prazos e o que atrasou. Clique num item e ele abre no meio, sem o painel sair do projeto. Volte a **Projetos** para comparar todos.

![No painel lateral: ver o andamento de um projeto, abrir os itens dele no meio da tela, voltar à lista de projetos e entrar em outro](docs/painel.gif)

### Saber se cabe no prazo

Arraste uma tarefa e veja na hora se o projeto estoura, por quantos dias e por causa de quem. Uma tarefa que começa antes de a anterior terminar também aparece.

![No cronograma: atrasar uma tarefa, ver o projeto passar do prazo, estender o prazo, criar um conflito de dependência e desfazer](docs/prazo.gif)

### Planejar a semana

Leve as tarefas sem data para um horário do calendário, ao lado das reuniões. Reservar um horário não mexe no prazo da tarefa.

![No calendário da semana: reservar horário para duas tarefas, esticar um deles, criar uma reunião e mudá-la de dia](docs/semana.gif)

## Onde fica cada coisa

| Lugar | Para quê | Como abrir |
|---|---|---|
| **Explorador** (esquerda, em teste) | achar, criar e organizar os itens, como pastas e notas | `Cmd+P` → **Abrir explorador de projetos** |
| **Hub** (centro) | todas as visualizações e a página de cada item | ícone na barra lateral ou `Cmd+P` → **Abrir hub de projetos** |
| **Painel** (direita) | os projetos em aberto, com andamento e atrasos, e a edição de um item | `Cmd+P` → **Abrir painel de projetos** |

## Instalar

O plugin ainda não está na lista de plugins da comunidade. Para instalar a partir do código, com Node.js e npm:

```bash
npm install
npm run build
```

O resultado fica em `Vault/.obsidian/plugins/work-items/`. Copie `main.js`, `manifest.json` e `styles.css` para `.obsidian/plugins/work-items/` do seu vault e ligue o plugin em **Settings** → **Community plugins**.

Precisa do Obsidian 1.5.7 ou mais novo. A tabela do hub e as bases de itens usam o Bases, a partir do 1.10; sem ele, o hub continua com Início, Quadro, Cronograma e Calendário. O desenvolvimento e os testes são no 1.16, no computador. O código evita o que não existe no celular, mas o uso nele ainda não foi testado.

## Começar

1. Abra o explorador: `Cmd+P` → **Work Items: Abrir explorador de projetos**.
2. Clique em **Novo projeto**, escreva o nome e dê Enter. A página dele abre no hub.
3. No explorador, botão direito no projeto → **Nova atividade** ou **Nova tarefa**.
4. Na página do projeto, abra o **Cronograma** e arraste na linha de uma tarefa para marcar as datas.

O guia completo, com os blocos para as suas notas, está em [COMO-USAR.md](COMO-USAR.md).

## Antes de usar com dados seus

- **Desinstalar o plugin apaga os itens.** Eles ficam em `items.jsonl`, na pasta do plugin, que o Obsidian remove inteira. Copie esse arquivo antes. Desativar ou atualizar não apaga nada.
- **O Obsidian Sync não leva o `items.jsonl`.** Para usar em mais de um aparelho, a sincronização precisa levar a pasta `.obsidian` inteira.

O plugin não acessa a internet.

## Desenvolver

```bash
npm run seed    # dados de demonstração em Vault/ (sobrescreve o items.jsonl de lá)
npm run dev     # build em watch, direto no vault de teste
npm test        # testes de unidade
npm run smoke   # as telas no Obsidian real, com o app aberto em Vault/
npm run gif     # regrava os GIFs acima no Obsidian real (precisa do ffmpeg)
```

Para o vault recarregar o plugin a cada build, instale nele o plugin [Hot Reload](https://github.com/pjeby/hot-reload).

O que o plugin precisa garantir, o modelo de dados e a arquitetura estão em [REQUISITOS.md](REQUISITOS.md). O que cada tela faz, sem depender de design nem do Obsidian, está em [INTERACOES.md](INTERACOES.md).

## Licença

MIT.

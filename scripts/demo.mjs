// Dados de demonstração: projetos em situações variadas, com datas em torno do dia dado. Puro.
//
// Datas são dias a partir de hoje (0 = hoje, -3 = três dias atrás). Fim de semana vai para o dia útil vizinho, para longe de hoje.

const PREFIX = { project: "prj", activity: "act", meeting: "mtg", task: "tsk" };
const pad = (n) => String(n).padStart(2, "0");

const slug = (s) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 28).replace(/^-+|-+$/g, "");

/**
 * Nós da árvore. `more`: `desc` (descrição), `after` (títulos, no mesmo projeto, dos itens de que depende),
 * `order` (posição manual), `note` (true = tem nota própria).
 */
const node = (type) => (title, status, start, end, more = {}, ...kids) => ({ type, title, status, start, end, more, kids });
const project = node("project");
const activity = node("activity");
const task = node("task");
/** Reunião: dia, hora de início e de fim. */
const meeting = (title, status, day, from, to, more = {}, ...kids) => ({ type: "meeting", title, status, start: day, end: day, from, to, more, kids });

const TREE = [
  // ---------- em andamento, completo: todos os tipos, vários níveis, reuniões com tarefas ----------
  project("Pesquisa de usabilidade do app de pagamentos", "doing", -45, 24, { color: "blue", note: true, category: "Pesquisa", desc: "Entender por que as pessoas abandonam o Pix agendado antes de confirmar.", text: "Hipótese principal: a tela de revisão mostra informação demais.\n\n- Público: 12 pessoas, metade com mais de 60 anos\n- Entrega: relatório e apresentação para a diretoria" },
    activity("Planejamento", "done", -45, -32, {},
      meeting("Kickoff com stakeholders", "done", -45, "10:00", "11:00", { note: true },
        task("Enviar ata do kickoff", "done", -45, -44),
        task("Alinhar escopo com o time de produto", "done", -44, -41)),
      task("Escrever plano de pesquisa", "done", -43, -36, { after: ["Alinhar escopo com o time de produto"] },
        task("Definir amostra e critérios", "done", -43, -41),
        task("Definir métricas", "done", -41, -39)),
      task("Construir roteiro de sessão", "done", -37, -32, { after: ["Escrever plano de pesquisa"] })),
    activity("Recrutamento", "done", -31, -17, {},
      task("Escrever questionário de triagem", "done", -31, -29),
      task("Contratar agência de recrutamento", "done", -30, -25),
      task("Confirmar 12 participantes", "done", -24, -17, { after: ["Contratar agência de recrutamento"] })),
    activity("Sessões de campo", "doing", -15, 3, { after: ["Recrutamento"], note: true },
      meeting("Sessão P01", "done", -13, "09:00", "10:00"),
      meeting("Sessão P02", "done", -13, "14:00", "15:00"),
      meeting("Sessão P03", "done", -8, "10:00", "11:00"),
      meeting("Sessão P04", "cancelled", -7, "10:00", "11:00", { desc: "Participante desistiu na véspera." }),
      meeting("Sessão P05", "todo", 0, "14:00", "15:00", {},
        task("Conferir gravador e termo de consentimento", "doing", 0, 0),
        task("Subir gravação e anotações", "todo", 1, 1)),
      meeting("Sessão P06", "todo", 1, "09:30", "10:30"),
      meeting("Sessão P07", "todo", 3, "16:00", "17:00"),
      task("Remarcar a sessão da P04", "blocked", -6, -1, { desc: "Aguardando a agência indicar outra pessoa com o mesmo perfil." })),
    activity("Análise e síntese", "doing", -5, 13, {},
      task("Transcrever sessões", "doing", -5, 4, {},
        task("Transcrever P01", "done", -5, -4),
        task("Transcrever P02", "done", -4, -3),
        task("Transcrever P03", "doing", -2, 0),
        task("Transcrever P05", "todo", 2, 4)),
      task("Codificar trechos", "todo", 5, 9, { after: ["Transcrever sessões"] },
        task("Montar livro de códigos", "todo", 5, 6, {},
          task("Revisar códigos com a segunda pesquisadora", "todo", 6, 7, {},
            task("Resolver divergências", "todo", 7, 8, {},
              task("Registrar as decisões no livro de códigos", "todo", 8, 8)))),
        task("Codificar todas as sessões", "todo", 8, 9)),
      task("Mapa de achados", "todo", 10, 13, { after: ["Codificar trechos"] })),
    activity("Entrega", "todo", 14, 24, { after: ["Análise e síntese"] },
      task("Escrever relatório", "todo", 14, 20),
      task("Montar apresentação", "todo", 17, 22, { after: ["Escrever relatório"] }),
      meeting("Apresentação para a diretoria", "todo", 24, "15:00", "16:30", { note: true, desc: "Levar três vídeos curtos." }))),

  // ---------- cadeia de dependências, com uma em conflito de datas (seta vermelha) ----------
  project("Novo site institucional", "doing", -20, 38, { color: "purple", note: true, category: "Produto", desc: "Trocar o site antigo sem perder as páginas mais acessadas.", base: true },
    activity("Conteúdo", "doing", -20, 7, {},
      task("Inventário das páginas atuais", "done", -20, -14),
      task("Escrever textos das páginas principais", "doing", -13, 2, { after: ["Inventário das páginas atuais"] },
        task("Página inicial", "done", -13, -9),
        task("Quem somos", "done", -8, -5),
        task("Serviços", "doing", -4, 0),
        task("Contato", "todo", 1, 2)),
      task("Revisão jurídica dos textos", "blocked", 0, 7, { after: ["Escrever textos das páginas principais"], desc: "O jurídico só volta do recesso na semana que vem." })),
    activity("Design", "doing", -14, 10, {},
      task("Protótipo navegável", "done", -14, -6),
      task("Guia de estilos", "doing", -5, 3, { after: ["Protótipo navegável"] }),
      task("Versão para celular", "todo", 4, 10, { after: ["Guia de estilos"] })),
    activity("Desenvolvimento", "todo", 7, 31, {},
      task("Preparar servidor de homologação", "todo", 7, 9),
      task("Montar as páginas", "todo", 8, 21, { after: ["Guia de estilos", "Preparar servidor de homologação"] }),
      task("Redirecionar os endereços antigos", "todo", 21, 24, { after: ["Montar as páginas"] }),
      task("Testes de acessibilidade", "todo", 17, 28, { after: ["Montar as páginas"], desc: "Começa antes de as páginas ficarem prontas: a seta do cronograma deve aparecer em vermelho." })),
    meeting("Decisão: vai ou não vai ao ar", "todo", 35, "11:00", "12:00", { after: ["Testes de acessibilidade"] }),
    task("Publicar", "todo", 38, 38, { after: ["Decisão: vai ou não vai ao ar", "Revisão jurídica dos textos"] })),

  // ---------- prazo do projeto estourado, muita coisa atrasada ----------
  project("Design system 2.0", "doing", -90, -4, { color: "cyan", note: true, category: "Produto", desc: "O prazo já passou. Serve para ver atraso no projeto e nas tarefas." },
    activity("Fundamentos", "done", -90, -60, {},
      task("Cores e contraste", "done", -90, -80), task("Tipografia", "done", -82, -72), task("Espaçamento e grade", "done", -74, -66), task("Ícones", "done", -70, -60)),
    activity("Componentes", "doing", -60, -8, {},
      task("Botões", "done", -60, -54), task("Campos de texto", "done", -55, -47), task("Seletores", "done", -48, -40),
      task("Tabela", "doing", -39, -12, { desc: "Falta o comportamento em tela pequena." },
        task("Ordenação", "done", -39, -30), task("Seleção de linhas", "done", -30, -22), task("Rolagem horizontal", "doing", -21, -12)),
      task("Janela modal", "doing", -20, -9), task("Avisos temporários", "todo", -15, -8), task("Navegação em abas", "blocked", -14, -8, { after: ["Tabela"] })),
    activity("Documentação", "todo", -10, -4, {},
      task("Exemplos de uso", "todo", -10, -6), task("Guia de contribuição", "todo", -8, -4))),

  // ---------- termina hoje ----------
  project("Fechamento do trimestre", "doing", -9, 0, { color: "yellow", category: "Operação" },
    task("Conferir notas fiscais", "done", -9, -6), task("Conciliar extratos", "done", -6, -3),
    task("Consolidar despesas por centro de custo", "doing", -2, 0), task("Enviar relatório à contabilidade", "todo", 0, 0, { after: ["Consolidar despesas por centro de custo"] }),
    meeting("Conferência final com o financeiro", "todo", 0, "17:00", "17:30")),

  // ---------- pessoal: ordem manual, itens parados, bloqueados e cancelados ----------
  project("Reforma do apartamento", "doing", -30, 60, { color: "orange", category: "Pessoal", desc: "Sem nota própria: os dados do projeto ficam só no plugin." },
    activity("Cozinha", "doing", -30, 15, { order: 1 },
      task("Escolher bancada", "done", -30, -20, { order: 1 }),
      task("Trocar encanamento", "blocked", -10, 2, { order: 3, desc: "Depende da liberação do condomínio." }),
      task("Instalar armários", "todo", 5, 15, { order: 2, after: ["Trocar encanamento"] })),
    activity("Banheiro", "paused", 10, 40, { order: 2 },
      task("Pedir três orçamentos", "paused", 10, 14), task("Comprar revestimento", "paused", 20, 25)),
    activity("Sala", "todo", null, null, { order: 3 },
      task("Pintar as paredes", "todo", null, null), task("Trocar as tomadas", "todo", null, null), task("Instalar ar-condicionado", "cancelled", null, null, { desc: "Fica para outro ano." })),
    task("Separar comprovantes para a garantia", "todo", null, 50)),

  // ---------- longo e repetitivo: reuniões toda semana ----------
  project("Curso de pesquisa qualitativa", "doing", -42, 35, { color: "green", note: true, category: "Estudo" },
    ...Array.from({ length: 12 }, (_, i) => {
      const day = -42 + i * 7;
      const name = ["Introdução", "Perguntas de pesquisa", "Entrevistas", "Observação", "Diário de campo", "Grupos focais", "Transcrição", "Codificação aberta", "Análise temática", "Saturação", "Relato", "Apresentações"][i];
      return meeting(`Aula ${i + 1}: ${name}`, day < 0 ? "done" : "todo", day, "19:00", "21:00", {},
        task(`Leitura da aula ${i + 1}`, day < -7 ? "done" : day < 0 ? "doing" : "todo", day - 5, day - 1));
    }),
    task("Trabalho final", "todo", 14, 33, {}, task("Escolher o tema", "doing", -3, 5), task("Coletar os dados", "todo", 14, 24, { after: ["Escolher o tema"] }), task("Escrever", "todo", 25, 33, { after: ["Coletar os dados"] }))),

  // ---------- ainda não começou ----------
  project("Viagem para o Chile", "todo", 45, 59, { color: "pink", category: "Pessoal", desc: "Santiago, Valparaíso e Atacama." },
    activity("Antes de ir", "todo", 5, 40, {},
      task("Renovar o passaporte", "todo", 5, 12), task("Comprar passagens", "todo", 6, 10), task("Seguro viagem", "todo", 30, 33), task("Reservar hotéis", "todo", 11, 18, { after: ["Comprar passagens"] })),
    activity("Roteiro", "todo", 45, 59, {},
      task("Santiago", "todo", 45, 49), task("Valparaíso", "todo", 49, 52), task("Atacama", "todo", 52, 58)),
    task("Lista de restaurantes", "todo", null, null), task("Trocar dinheiro", "todo", null, null)),

  // ---------- parado: os itens acompanham, sem mudar de status ----------
  project("Migração do CRM", "paused", -50, 20, { color: "yellow", note: true, category: "Operação", desc: "Parado até a renovação do contrato. Os itens somem do quadro e do calendário, mas mantêm o status." },
    activity("Exportação", "done", -50, -35, {}, task("Mapear campos", "done", -50, -44), task("Exportar contatos", "done", -43, -35)),
    activity("Importação", "doing", -34, 5, {}, task("Limpar contatos repetidos", "doing", -34, -2), task("Importar em lotes", "todo", 0, 5, { after: ["Limpar contatos repetidos"] })),
    meeting("Treinamento da equipe comercial", "todo", 2, "10:00", "12:00")),

  // ---------- encerrados ----------
  project("Podcast da equipe", "cancelled", -70, -20, { color: "cyan", category: "Comunicação", desc: "Cancelado depois do episódio piloto." },
    task("Gravar o piloto", "done", -70, -60), task("Editar o piloto", "done", -59, -50), task("Escolher convidados", "todo", -45, -30), task("Comprar microfones", "cancelled", -45, -40)),
  project("Relatório anual", "done", -120, -30, { color: "purple", note: true, category: "Comunicação", desc: "Feito, com uma pendência que ficou aberta de propósito." },
    task("Reunir indicadores", "done", -120, -95), task("Redação", "done", -94, -60), task("Diagramação", "done", -59, -38), task("Impressão", "done", -37, -30), task("Enviar exemplares para a biblioteca", "todo", -29, -25)),

  // ---------- extremos ----------
  project("Plano de comunicação interna para a mudança de escritório, incluindo avisos, mapa de lugares e perguntas frequentes de todas as equipes", "todo", 3, 30, { color: "blue", category: "Comunicação", desc: "Nome comprido de propósito." },
    task("Escrever o primeiro aviso, combinar o texto com a diretoria e decidir por quais canais ele sai em cada uma das unidades", "todo", 3, 6),
    task("Mapa de lugares", "todo", 7, 20), task("Perguntas frequentes", "todo", 10, 30)),
  project("Ideias para o próximo ano", "todo", null, null, { desc: "Projeto vazio e sem data." }),

  // ---------- fora de projeto ----------
  task("Responder e-mail da coordenação", "todo", 0, 0), task("Pagar o condomínio", "todo", -2, -2), task("Agendar consulta médica", "todo", 1, 1),
  task("Comprar presente de aniversário", "doing", -1, 2), task("Devolver livro à biblioteca", "blocked", -5, -3, { desc: "A biblioteca está fechada para reforma." }),
  task("Backup do computador", "done", -4, -4), task("Organizar as fotos", "todo", null, null), task("Pesquisar um teclado novo", "paused", null, null),
  task("Preparar aula aberta", "todo", 1, 6, { note: true, desc: "## Roteiro\n\n1. Abertura\n2. **Exercício em dupla**\n3. Perguntas\n\n- [x] Reservar a sala\n- [ ] Imprimir o material" }, task("Fazer os slides", "todo", 1, 4), task("Ensaiar", "todo", 5, 6, { after: ["Fazer os slides"] })),
  meeting("Alinhamento semanal da equipe", "done", -7, "09:00", "09:30"), meeting("Alinhamento semanal da equipe", "todo", 0, "09:00", "09:30"), meeting("Alinhamento semanal da equipe", "todo", 7, "09:00", "09:30"),
  meeting("Conversa individual com a gestora", "todo", 0, "11:00", "11:45", { note: true }, task("Levar dúvidas sobre férias", "todo", 0, 0)),
];

/** Dados que só aparecem por engano ou edição à mão: o plugin mostra ⚠ e nunca os esconde. */
function brokenItems(stamp) {
  const item = (id, parent_id, title) => ({ id, type: "task", parent_id, title, status: "todo", start: null, end: null, note: null, event_id: null, created: stamp, updated: stamp, deleted: false });
  return [
    item("tsk-demo-sem-pai", "act-que-nao-existe", "Tarefa cujo pai não existe mais"),
    item("tsk-demo-ciclo-a", "tsk-demo-ciclo-b", "Ciclo: A está dentro de B"),
    item("tsk-demo-ciclo-b", "tsk-demo-ciclo-a", "Ciclo: B está dentro de A"),
  ];
}

/** `items` e `broken` são as linhas; `notes` diz quais itens têm nota (por id) e o que pôr nela. */
export function demoItems(today) {
  const at = (n) => {
    if (n === null) return null;
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
    if (n !== 0) while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + Math.sign(n));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const ids = new Set();
  const items = [];
  const extras = new Map();
  const visit = (n, parent, scope) => {
    const stem = `${PREFIX[n.type]}-${slug(n.title)}`;
    let id = stem;
    for (let i = 2; ids.has(id); i++) id = `${stem}-${i}`;
    ids.add(id);
    const names = n.type === "project" || !scope ? new Map() : scope;
    names.set(n.title, id);
    const { after = [], order = null, desc = null, category = null, color = null, note = false, text = "", base = false } = n.more;
    const created = `${at(Math.min(n.start ?? -10, 0) - 3)}T09:00:00`;
    const item = {
      id, type: n.type, parent_id: parent, title: n.title, status: n.status,
      start: n.from ? `${at(n.start)}T${n.from}` : at(n.start), end: n.to ? `${at(n.end)}T${n.to}` : at(n.end),
      note: null, event_id: null, created, updated: n.status === "done" ? `${at(Math.min(n.end ?? 0, 0))}T18:00:00` : created, deleted: false,
    };
    items.push(item);
    if (note) extras.set(id, { text, base });
    for (const k of n.kids) visit(k, id, names);
    if (after.length) links.push([item, after, names]);
    if (order !== null) item.order = order;
    if (desc) item.description = desc;
    if (category) item.category = category;
    if (color) item.color = color;
  };
  const links = [];
  for (const n of TREE) visit(n, null, null);
  for (const [item, after, names] of links)
    item.depends_on = after.map((title) => {
      const id = names.get(title);
      if (!id) throw new Error(`"${item.title}" depende de "${title}", que não existe no projeto`);
      return id;
    });
  return { items, broken: brokenItems(`${at(-1)}T09:00:00`), notes: extras };
}

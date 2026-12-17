// Starter data used until the Asana / Clockify migration fills the real database.
// Dates are relative to "today" so the demo always shows overdue / today / upcoming work.
import { addDays, format, setHours, setMinutes, startOfDay } from "date-fns";
import { buildPlan } from "./planning";
import type {
  Activity,
  Client,
  Comment,
  Holiday,
  MyPlacement,
  MySection,
  Notification,
  SavedView,
  Section,
  Status,
  Tag,
  Task,
  TaskTemplate,
  TimeEntry,
  User,
  ViewFilters,
} from "./types";
import { nationalHolidays } from "./recurrence";

const day = (offset: number) => format(addDays(new Date(), offset), "yyyy-MM-dd");
const at = (offset: number, h: number, m = 0) =>
  setMinutes(setHours(startOfDay(addDays(new Date(), offset)), h), m).toISOString();

const ALL = ["u-marcelo", "u-bruno", "u-marcelly", "u-alessandra"];

export const seedUsers: User[] = [
  {
    id: "u-marcelo",
    name: "Marcelo Santos",
    email: "marcelo@idonea.com.br",
    role: "admin",
    color: "#1E5EEB",
  },
  {
    id: "u-bruno",
    name: "Bruno Jordão",
    email: "bruno@idonea.com.br",
    role: "admin",
    color: "#0B4294",
  },
  {
    id: "u-marcelly",
    name: "Marcelly Gandra",
    email: "marcelly@idonea.com.br",
    role: "membro",
    color: "#0E8FBF",
  },
  {
    id: "u-alessandra",
    name: "Alessandra Borges",
    email: "alessandra@idonea.com.br",
    role: "membro",
    color: "#7A4FD6",
  },
];

/** everyone in the demo, including a guest of Vitta Saúde (read-only, one client) */
export const seedPeople: User[] = [
  ...seedUsers,
  {
    id: "u-carla",
    name: "Carla Mendes",
    email: "carla@vittasaude.com.br",
    role: "convidado",
    color: "#2BB5A0",
    guestClientId: "c-vitta",
  },
];

export const seedHolidays: Holiday[] = [
  ...nationalHolidays(new Date().getFullYear()),
  ...nationalHolidays(new Date().getFullYear() + 1),
];

export const seedClients: Client[] = [
  { id: "c-dc4all", name: "Data Center 4 All", color: "#F06A6A", memberIds: ALL },
  {
    id: "c-vitta",
    name: "Vitta Saúde",
    color: "#00AEEF",
    memberIds: ["u-marcelo", "u-bruno", "u-marcelly"],
  },
  {
    id: "c-up",
    name: "UP Refeições",
    color: "#F1A33C",
    memberIds: ["u-marcelo", "u-alessandra", "u-marcelly"],
  },
  { id: "c-idonea", name: "Idônea (interno)", color: "#3B7BFF", memberIds: ALL },
];

export const seedStatuses: Status[] = [
  { id: "st-pendente", name: "Pendente", color: "#F06A6A", order: 0, done: false },
  { id: "st-faltam", name: "Faltam informações", color: "#F1A33C", order: 1, done: false },
  { id: "st-alteracao", name: "Alteração", color: "#E8618C", order: 2, done: false },
  { id: "st-andamento", name: "Em andamento", color: "#3B7BFF", order: 3, done: false },
  { id: "st-revisao", name: "Revisão", color: "#9B6BF2", order: 4, done: false },
  { id: "st-aprovacao", name: "Enviar para aprovação", color: "#00AEEF", order: 5, done: false },
  { id: "st-publicar", name: "Publicar", color: "#2BB5A0", order: 6, done: false },
  { id: "st-publicado", name: "Publicado/Finalizado", color: "#34C77B", order: 7, done: true },
  { id: "st-cobrar", name: "Cobrar", color: "#C9A227", order: 8, done: false },
];

export const seedTags: Tag[] = [
  { id: "tg-atendimento", name: "Atendimento", color: "#00AEEF" },
  { id: "tg-reuniao", name: "Reunião", color: "#9B6BF2" },
  { id: "tg-design", name: "Design", color: "#E8618C" },
  { id: "tg-redacao", name: "Redação", color: "#F1A33C" },
  { id: "tg-midias", name: "Mídias pagas", color: "#2BB5A0" },
];

export const seedSections: Section[] = [
  { id: "s-identidade", clientId: "c-dc4all", name: "Identidade Visual", order: 0 },
  { id: "s-posts", clientId: "c-dc4all", name: "Posts - 8 / mês", order: 1 },
  { id: "s-curso", clientId: "c-dc4all", name: "Curso Data Center Fundamentos", order: 2 },
  { id: "s-vitta", clientId: "c-vitta", name: "Entregas", order: 0 },
  { id: "s-up", clientId: "c-up", name: "Posts", order: 0 },
  { id: "s-int", clientId: "c-idonea", name: "Redes sociais", order: 0 },
];

let n = 0;
const t = (p: Partial<Task> & Pick<Task, "clientId" | "sectionId" | "name">): Task => ({
  id: `t-${++n}`,
  parentId: null,
  tema: "",
  assigneeId: null,
  workDate: null,
  dueDate: null,
  statusId: "st-pendente",
  estimateHours: 0,
  urgent: false,
  description: "",
  dependsOn: [],
  tagIds: [],
  order: n,
  createdAt: at(-10, 9),
  ...p,
});

export const seedTasks: Task[] = [
  // ---- Data Center 4 All -----------------------------------------------------
  t({
    id: "t-1",
    clientId: "c-dc4all",
    sectionId: "s-identidade",
    name: "Certificado",
    tema: "Curso Data Center Fundamentos",
    assigneeId: "u-marcelly",
    workDate: day(0),
    dueDate: day(14),
    estimateHours: 1,
    tagIds: ["tg-design"],
  }),
  t({
    id: "t-2",
    clientId: "c-dc4all",
    sectionId: "s-identidade",
    name: "Capa do produto",
    tema: "Data Center - Fundamentos",
    assigneeId: "u-marcelly",
    workDate: day(4),
    estimateHours: 0.75,
    statusId: "st-andamento",
  }),
  t({
    id: "t-3",
    clientId: "c-dc4all",
    sectionId: "s-identidade",
    name: "Capa do podcast",
    tema: "Podcast - Capa",
    assigneeId: "u-marcelly",
    workDate: day(3),
    estimateHours: 1,
  }),
  t({
    id: "t-4",
    clientId: "c-dc4all",
    sectionId: "s-posts",
    name: "Post solicitado",
    tema: "Out - Update - Redata e o custo dos data centers",
    assigneeId: "u-bruno",
    workDate: day(0),
    dueDate: day(0),
    estimateHours: 0.5,
    urgent: true,
    statusId: "st-revisao",
    tagIds: ["tg-redacao"],
    description:
      "Post de atualização sobre o custo dos data centers. Cliente pediu para sair ainda hoje.",
  }),
  t({
    id: "t-5",
    clientId: "c-dc4all",
    sectionId: "s-posts",
    name: "Post",
    tema: "Dez - Market - Grandes Marcas: Refrigeração",
    assigneeId: "u-alessandra",
    workDate: day(49),
    estimateHours: 0.25,
  }),
  t({
    id: "t-6",
    clientId: "c-dc4all",
    sectionId: "s-posts",
    name: "Post",
    tema: "Nov - Market - Grandes Marcas: UPS",
    assigneeId: "u-alessandra",
    workDate: day(19),
    estimateHours: 0.25,
    statusId: "st-faltam",
  }),
  t({
    id: "t-7",
    clientId: "c-dc4all",
    sectionId: "s-posts",
    name: "Post",
    tema: "Out - Market - Grandes Marcas: Geradores",
    assigneeId: "u-alessandra",
    workDate: day(-3),
    dueDate: day(-1),
    estimateHours: 0.25,
    statusId: "st-aprovacao",
  }),
  t({
    id: "t-8",
    clientId: "c-dc4all",
    sectionId: "s-posts",
    name: "Post",
    tema: "Out - Dica técnica: PUE",
    assigneeId: "u-bruno",
    workDate: day(-6),
    estimateHours: 0.5,
    statusId: "st-publicado",
  }),
  t({
    id: "t-9",
    clientId: "c-dc4all",
    sectionId: "s-curso",
    name: "Roteiro módulo 2",
    tema: "Curso Data Center Fundamentos",
    assigneeId: "u-marcelo",
    workDate: day(1),
    dueDate: day(6),
    estimateHours: 3,
    statusId: "st-andamento",
  }),
  t({
    id: "t-10",
    clientId: "c-dc4all",
    sectionId: "s-curso",
    name: "Edição aulas 1–3",
    tema: "Curso Data Center Fundamentos",
    assigneeId: "u-bruno",
    workDate: day(-2),
    dueDate: day(-1),
    estimateHours: 4,
    statusId: "st-alteracao",
  }),
  t({
    id: "t-11",
    clientId: "c-dc4all",
    sectionId: "s-curso",
    name: "Cobrar parcela 2",
    tema: "Financeiro do curso",
    assigneeId: "u-marcelo",
    workDate: day(2),
    estimateHours: 0.25,
    statusId: "st-cobrar",
  }),
  t({
    id: "t-12",
    clientId: "c-dc4all",
    sectionId: "s-curso",
    name: "Reunião de alinhamento",
    tema: "Tarefa simples, sem etapas",
    assigneeId: "u-marcelo",
    workDate: day(3),
    estimateHours: 1,
  }),

  // ---- Vitta Saúde: a large delivery split into steps -------------------------
  t({
    id: "t-site",
    clientId: "c-vitta",
    sectionId: "s-vitta",
    name: "Site institucional",
    tema: "Site Vitta",
    assigneeId: "u-marcelo",
    workDate: day(2),
    dueDate: day(12),
    statusId: "st-andamento",
    // overall forecast of the delivery; only the 2 h of coordination occupy Marcelo's pauta
    estimateHours: 29,
    directHours: 2,
    description: "Coordenação geral do site. As etapas abaixo têm responsáveis e prazos próprios.",
  }),
  t({
    id: "t-site-1",
    parentId: "t-site",
    clientId: "c-vitta",
    sectionId: "s-vitta",
    name: "Textos",
    assigneeId: "u-marcelly",
    workDate: day(-2),
    dueDate: day(1),
    estimateHours: 4,
    statusId: "st-revisao",
    order: 0,
    tagIds: ["tg-redacao"],
  }),
  t({
    id: "t-site-2",
    parentId: "t-site",
    clientId: "c-vitta",
    sectionId: "s-vitta",
    name: "Layout",
    assigneeId: "u-marcelly",
    workDate: day(0),
    dueDate: day(3),
    estimateHours: 6,
    statusId: "st-andamento",
    order: 1,
    tagIds: ["tg-design"],
  }),
  t({
    id: "t-site-3",
    parentId: "t-site",
    clientId: "c-vitta",
    sectionId: "s-vitta",
    name: "Desenvolvimento",
    assigneeId: "u-bruno",
    workDate: day(4),
    dueDate: day(9),
    estimateHours: 12,
    // 12 h spread at 4 h per business day
    plan: buildPlan(
      { mode: "perDay", total: 12, start: day(4), perDay: 4 },
      new Set(),
      null,
      at(0, 9),
    ),
    order: 2,
    dependsOn: ["t-site-2"],
  }),
  t({
    id: "t-site-4",
    parentId: "t-site",
    clientId: "c-vitta",
    sectionId: "s-vitta",
    name: "SEO",
    assigneeId: "u-bruno",
    workDate: day(8),
    dueDate: day(10),
    estimateHours: 3,
    order: 3,
    description:
      "Títulos, descrições e palavras-chave das páginas principais. Conferir o Search Console depois da publicação.",
  }),
  t({
    id: "t-site-5",
    parentId: "t-site",
    clientId: "c-vitta",
    sectionId: "s-vitta",
    name: "Revisão",
    assigneeId: "u-marcelo",
    workDate: day(11),
    dueDate: day(12),
    estimateHours: 2,
    order: 4,
  }),
  t({
    id: "t-13",
    clientId: "c-vitta",
    sectionId: "s-vitta",
    name: "Formulário de agendamento",
    tema: "Site Vitta",
    assigneeId: "u-marcelly",
    workDate: day(7),
    dueDate: day(10),
    estimateHours: 4,
    statusId: "st-faltam",
  }),

  // ---- UP Refeições -----------------------------------------------------------
  t({
    id: "t-post",
    clientId: "c-up",
    sectionId: "s-up",
    name: "Post de novembro",
    tema: "Instagram UP",
    assigneeId: "u-alessandra",
    workDate: day(1),
    dueDate: day(5),
    statusId: "st-andamento",
  }),
  t({
    id: "t-post-1",
    parentId: "t-post",
    clientId: "c-up",
    sectionId: "s-up",
    name: "Redação",
    assigneeId: "u-alessandra",
    workDate: day(0),
    estimateHours: 0.5,
    statusId: "st-andamento",
    order: 0,
    tagIds: ["tg-redacao"],
  }),
  t({
    id: "t-post-2",
    parentId: "t-post",
    clientId: "c-up",
    sectionId: "s-up",
    name: "Arte",
    assigneeId: "u-marcelly",
    workDate: day(1),
    estimateHours: 1,
    order: 1,
    tagIds: ["tg-design"],
  }),
  t({
    id: "t-post-3",
    parentId: "t-post",
    clientId: "c-up",
    sectionId: "s-up",
    name: "Aprovação",
    assigneeId: "u-alessandra",
    workDate: day(2),
    estimateHours: 0.25,
    statusId: "st-aprovacao",
    order: 2,
  }),
  t({
    id: "t-post-4",
    parentId: "t-post",
    clientId: "c-up",
    sectionId: "s-up",
    name: "Agendamento",
    assigneeId: "u-alessandra",
    workDate: day(3),
    estimateHours: 0.25,
    order: 3,
  }),
  t({
    id: "t-14",
    clientId: "c-up",
    sectionId: "s-up",
    name: "Cobrar fatura de outubro",
    tema: "Financeiro",
    assigneeId: "u-marcelo",
    workDate: day(1),
    estimateHours: 0.25,
    statusId: "st-cobrar",
  }),

  // ---- Idônea (interno) ---------------------------------------------------------
  t({
    id: "t-16",
    clientId: "c-idonea",
    sectionId: "s-int",
    name: "Calendário editorial Nov",
    tema: "Instagram Idônea",
    assigneeId: "u-alessandra",
    workDate: day(1),
    estimateHours: 2,
    statusId: "st-andamento",
  }),
  t({
    id: "t-17",
    clientId: "c-idonea",
    sectionId: "s-int",
    name: "Case Data Center 4 All",
    tema: "Portfólio",
    assigneeId: "u-marcelo",
    workDate: day(8),
    estimateHours: 2,
  }),
];

let e = 0;
const te = (
  userId: string,
  offset: number,
  h1: number,
  m1: number,
  h2: number,
  m2: number,
  rest: Partial<TimeEntry>,
): TimeEntry => ({
  id: `te-${++e}`,
  userId,
  description: "",
  clientId: null,
  taskId: null,
  tagIds: [],
  start: at(offset, h1, m1),
  end: at(offset, h2, m2),
  edits: [],
  ...rest,
});

export const seedTimeEntries: TimeEntry[] = [
  te("u-marcelo", 0, 8, 30, 9, 10, {
    description: "Atendimento cliente DC4All",
    clientId: "c-dc4all",
    tagIds: ["tg-atendimento"],
  }),
  te("u-marcelo", 0, 9, 15, 10, 45, {
    description: "Roteiro módulo 2",
    clientId: "c-dc4all",
    taskId: "t-9",
  }),
  te("u-marcelo", -1, 9, 0, 11, 30, {
    description: "Roteiro módulo 2",
    clientId: "c-dc4all",
    taskId: "t-9",
  }),
  te("u-marcelo", -1, 14, 0, 15, 0, {
    description: "Reunião de pauta semanal",
    clientId: "c-idonea",
    tagIds: ["tg-reuniao"],
  }),
  te("u-marcelo", -2, 10, 0, 12, 15, {
    description: "Case Data Center 4 All",
    clientId: "c-idonea",
    taskId: "t-17",
  }),
  te("u-marcelo", -2, 15, 0, 15, 45, {
    description: "Site institucional",
    clientId: "c-vitta",
    taskId: "t-site",
    tagIds: ["tg-reuniao"],
  }),
  te("u-marcelo", -3, 13, 30, 14, 0, {
    description: "Cobrar parcela 2",
    clientId: "c-dc4all",
    taskId: "t-11",
    tagIds: ["tg-atendimento"],
  }),
  te("u-marcelo", -4, 9, 0, 12, 0, {
    description: "Planejamento do curso",
    clientId: "c-dc4all",
    tagIds: ["tg-redacao"],
  }),
  te("u-bruno", 0, 8, 0, 8, 40, {
    description: "Post solicitado",
    clientId: "c-dc4all",
    taskId: "t-4",
    tagIds: ["tg-redacao"],
  }),
  te("u-bruno", -1, 9, 0, 13, 20, {
    description: "Edição aulas 1–3",
    clientId: "c-dc4all",
    taskId: "t-10",
  }),
  te("u-bruno", -3, 9, 0, 11, 0, {
    description: "Edição aulas 1–3",
    clientId: "c-dc4all",
    taskId: "t-10",
  }),
  te("u-marcelly", 0, 9, 0, 10, 10, {
    description: "Certificado",
    clientId: "c-dc4all",
    taskId: "t-1",
    tagIds: ["tg-design"],
  }),
  te("u-marcelly", -1, 9, 0, 12, 40, {
    description: "Textos",
    clientId: "c-vitta",
    taskId: "t-site-1",
    tagIds: ["tg-redacao"],
  }),
  te("u-marcelly", -2, 13, 0, 13, 50, {
    description: "Capa do produto",
    clientId: "c-dc4all",
    taskId: "t-2",
    tagIds: ["tg-design"],
  }),
  te("u-marcelly", 0, 10, 30, 12, 0, {
    description: "Layout",
    clientId: "c-vitta",
    taskId: "t-site-2",
    tagIds: ["tg-design"],
  }),
  te("u-alessandra", -1, 10, 0, 11, 0, {
    description: "Calendário editorial Nov",
    clientId: "c-idonea",
    taskId: "t-16",
  }),
  te("u-alessandra", -3, 15, 0, 15, 25, {
    description: "Post Geradores",
    clientId: "c-dc4all",
    taskId: "t-7",
    tagIds: ["tg-redacao"],
  }),
  te("u-alessandra", 0, 9, 0, 9, 35, {
    description: "Redação",
    clientId: "c-up",
    taskId: "t-post-1",
    tagIds: ["tg-redacao"],
  }),
];

export const seedComments: Comment[] = [
  {
    id: "cm-1",
    taskId: "t-4",
    userId: "u-marcelo",
    text: "@Bruno Jordão o cliente confirmou os números, pode seguir.",
    createdAt: at(0, 8, 5),
  },
  {
    id: "cm-2",
    taskId: "t-4",
    userId: "u-bruno",
    text: "Fechado, envio para revisão até 11h.",
    createdAt: at(0, 8, 12),
  },
];

export const seedActivity: Activity[] = [
  {
    id: "a-1",
    taskId: "t-4",
    userId: "u-marcelo",
    text: "marcou como URGENTE",
    createdAt: at(0, 7, 58),
  },
  {
    id: "a-2",
    taskId: "t-4",
    userId: "u-bruno",
    text: "mudou o status para Revisão",
    createdAt: at(0, 8, 41),
  },
  {
    id: "a-3",
    taskId: "t-site-1",
    userId: "u-marcelly",
    text: "mudou o status para Revisão",
    createdAt: at(-1, 12, 41),
  },
];

export const seedNotifications: Notification[] = [
  {
    id: "n-1",
    userId: "u-marcelo",
    kind: "mention",
    text: "Você foi mencionado em Post solicitado",
    taskId: "t-4",
    read: false,
    createdAt: at(0, 8, 12),
  },
  {
    id: "n-2",
    userId: "u-marcelo",
    kind: "update",
    text: "Edição aulas 1–3 passou do prazo máximo",
    taskId: "t-10",
    read: false,
    createdAt: at(0, 7, 0),
  },
  {
    id: "n-3",
    userId: "u-marcelo",
    kind: "assignment",
    text: "Você foi atribuído a Cobrar parcela 2",
    taskId: "t-11",
    read: true,
    createdAt: at(-2, 16, 0),
  },
];

// ---- Minhas tarefas: personal sections (Bruno's routine from the Asana screenshot) ----

export const seedMySections: MySection[] = [
  { id: "ms-0", userId: "u-marcelo", name: "Recém atribuídas", order: 0, inbox: true },
  { id: "ms-1", userId: "u-marcelo", name: "Hoje", order: 1, inbox: false },
  { id: "ms-2", userId: "u-marcelo", name: "Em andamento", order: 2, inbox: false },
  { id: "ms-3", userId: "u-marcelo", name: "A fazer amanhã", order: 3, inbox: false },
];

export const seedMyPlacements: MyPlacement[] = [
  { userId: "u-marcelo", taskId: "t-11", sectionId: "ms-1", order: 0 },
  { userId: "u-marcelo", taskId: "t-9", sectionId: "ms-2", order: 0 },
  { userId: "u-marcelo", taskId: "t-site", sectionId: "ms-2", order: 1 },
];

// ---- Task templates (Idônea maintains its own) ----

export const seedTemplates: TaskTemplate[] = [
  {
    id: "tpl-site",
    name: "Site institucional",
    description:
      "Entrega completa de site: conteúdo, layout, desenvolvimento, SEO e revisão final.",
    estimateHours: 0,
    order: 0,
    steps: [
      {
        id: "tpl-site-1",
        name: "Textos",
        description: "Levantar conteúdo com o cliente e redigir as páginas.",
        estimateHours: 4,
      },
      {
        id: "tpl-site-2",
        name: "Layout",
        description: "Layout das páginas principais seguindo a identidade do cliente.",
        estimateHours: 6,
      },
      {
        id: "tpl-site-3",
        name: "Desenvolvimento",
        description: "Montagem e publicação em ambiente de testes.",
        estimateHours: 12,
      },
      {
        id: "tpl-site-4",
        name: "SEO",
        description: "Títulos, descrições e palavras-chave das páginas principais.",
        estimateHours: 3,
      },
      {
        id: "tpl-site-5",
        name: "Revisão",
        description: "Revisão final com o cliente antes de publicar.",
        estimateHours: 2,
      },
    ],
  },
  {
    id: "tpl-post",
    name: "Post para redes sociais",
    description: "Post completo, da redação ao agendamento.",
    estimateHours: 0,
    order: 1,
    steps: [
      { id: "tpl-post-1", name: "Redação", description: "", estimateHours: 0.5 },
      { id: "tpl-post-2", name: "Arte", description: "", estimateHours: 1 },
      {
        id: "tpl-post-3",
        name: "Aprovação",
        description: "Enviar ao cliente e registrar o retorno.",
        estimateHours: 0.25,
      },
      { id: "tpl-post-4", name: "Agendamento", description: "", estimateHours: 0.25 },
    ],
  },
  {
    id: "tpl-email",
    name: "E-mail marketing",
    description: "",
    estimateHours: 0,
    order: 2,
    steps: [
      { id: "tpl-email-1", name: "Texto", description: "", estimateHours: 1 },
      { id: "tpl-email-2", name: "Layout", description: "", estimateHours: 1.5 },
      { id: "tpl-email-3", name: "Teste de envio", description: "", estimateHours: 0.25 },
    ],
  },
];

// ---- Saved views (Asana "filtered views") ----

const anyDate = { mode: "any", from: null, to: null } as const;
const filters = (f: Partial<ViewFilters>): ViewFilters => ({
  assigneeIds: [],
  clientIds: [],
  statusIds: [],
  tagIds: [],
  workDate: { ...anyDate },
  dueDate: { ...anyDate },
  urgentOnly: false,
  includeDone: false,
  ...f,
});

export const seedSavedViews: SavedView[] = [
  {
    id: "v-aprovacao",
    ownerId: "u-marcelo",
    name: "Aprovação / Cobrar",
    shared: true,
    order: 0,
    filters: filters({ statusIds: ["st-aprovacao", "st-cobrar"] }),
    groupBy: "client",
    sortBy: "workDate",
    manualOrder: [],
  },
  {
    id: "v-alessandra",
    ownerId: "u-marcelo",
    name: "Alessandra",
    shared: true,
    order: 1,
    filters: filters({ assigneeIds: ["u-alessandra"] }),
    groupBy: "none",
    sortBy: "workDate",
    manualOrder: [],
  },
  {
    id: "v-bruno",
    ownerId: "u-marcelo",
    name: "Bruno",
    shared: true,
    order: 2,
    filters: filters({ assigneeIds: ["u-bruno"] }),
    groupBy: "none",
    sortBy: "workDate",
    manualOrder: [],
  },
];

export const emptyFilters = () => filters({});

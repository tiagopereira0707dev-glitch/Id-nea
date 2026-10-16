# Idônea Workspace

Plataforma de gestão de projetos (estilo Asana) com controle de horas nativo (estilo Clockify) para a Idônea Comunicação.

Projeto no Lovable: https://lovable.dev/projects/da016d38-0dcb-4737-bb4c-9f2e7540686d — commits em `main` sincronizam com o editor.

## Stack

TanStack Start + React 19 + TypeScript + Tailwind v4 (template Lovable), `zustand` para estado, `date-fns`, `lucide-react`.
Exportação de relatórios com `xlsx`, `jspdf` e `jspdf-autotable` (carregados sob demanda).

```sh
bun install      # ou npm i
bun run dev
bun run build
bun run lint
bun run test
```

## Estrutura

```
src/
  routes/       rotas (file-based) — cada arquivo só monta a tela correspondente
  features/     telas: Dashboard, MyTasks, Projects, ProjectPage (+ project/List|Board|Calendar), Timesheet, Reports, Settings
  components/   shell (Layout), drawer da tarefa, cronômetro, gráficos e componentes comuns
  store/        estado da aplicação (useStore)
  lib/          tipos de domínio, seed, helpers e exportação
```

## Telas

| Rota | Tela |
|---|---|
| `/` | Painel — cronômetro, KPIs, horas da semana, tarefas de hoje, projetos, radar de riscos, capacidade da equipe (admin) |
| `/minhas-tarefas` | Minhas tarefas — Atrasadas / Hoje / Próximos 7 dias / Mais tarde, ou calendário |
| `/projetos` | Projetos agrupados por cliente |
| `/projetos/$id` | Projeto — Lista (seções editáveis, arrastar e soltar, TOT por seção), Quadro (por status ou seção), Calendário |
| `/horas` | Controle de horas — barra rápida, registros por dia, visão semanal, lançamento manual |
| `/relatorios` | Relatórios resumido e detalhado, exportação CSV / XLSX / PDF |
| `/configuracoes` | (admin) Logo, status, etiquetas, equipe e permissões, migração Asana/Clockify |

## Regras de negócio

- **Duas datas**: data de trabalho (o "Data de conclusão" do Asana) e prazo máx.; alerta quando a data de trabalho passa do prazo.
- **Urgente é etiqueta**, não status — a tarefa pode ser urgente e continuar "Em revisão".
- **Status editáveis pelo admin** (nome, cor, ordem, se finaliza): Pendente, Faltam informações, Alteração, Em andamento, Revisão, Enviar para aprovação, Publicar, Publicado/Finalizado, Cobrar.
- **Um cronômetro ativo por usuário**; o tempo é calculado a partir do `start` gravado, então fechar o navegador não perde horas.
- **Edição de horas**: membro edita os próprios registros só no mesmo dia; depois disso apenas admin, com histórico (quem, quando, antes → depois).
- **Estimado × trabalhado** na tarefa, na seção e nos relatórios.
- Perfis **Administrador** e **Membro**. O seletor "Entrar como" no avatar é temporário, até o login via Supabase.

## Próxima etapa — backend (Supabase)

`src/lib/types.ts` espelha as tabelas: `users, clients, projects, sections, statuses, tags, tasks, time_entries, comments, activity, notifications`.
Cada ação de `src/store/useStore.ts` vira uma mutação no Supabase; o seed (`src/lib/seed.ts`) sai quando a migração do Asana/Clockify rodar.
No servidor: índice único parcial `time_entries(user_id) where end is null` (um timer ativo), RLS para a regra de edição no mesmo dia, Storage para anexos e Auth no lugar do seletor de usuário.
Enquanto o estado é local, o shell renderiza só no cliente (`ClientOnly` em `__root.tsx`).

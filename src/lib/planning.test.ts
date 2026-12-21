import { describe, expect, it } from "vitest";
import {
  buildPlan,
  distributed,
  futureHours,
  shiftPlan,
  sumDays,
  freezeBaselines,
  hoursOnDay,
  overallForecast,
  pautaHours,
  reference,
  spreadPerDay,
  spreadUntil,
} from "./planning";
import type { Task } from "./types";

const task = (p: Partial<Task> = {}): Task => ({
  id: "t",
  clientId: "c",
  sectionId: "s",
  parentId: null,
  name: "Tarefa",
  tema: "",
  assigneeId: "u",
  workDate: null,
  dueDate: null,
  statusId: "pendente",
  estimateHours: 0,
  urgent: false,
  description: "",
  dependsOn: [],
  tagIds: [],
  order: 0,
  createdAt: "2026-12-17T12:00:00Z",
  ...p,
});
const none = new Set<string>();
const NOW = "2026-12-17T12:00:00.000Z";

describe("distribuição em dias úteis", () => {
  it("por horas por dia: pula fim de semana e feriado e informa o término", () => {
    // sexta 18/12, segunda 21/12 é feriado no teste, então segue na terça
    const days = spreadPerDay(5, 2, "2026-12-18", new Set(["2026-12-21"]));
    expect(days).toEqual([
      { date: "2026-12-18", hours: 2 },
      { date: "2026-12-22", hours: 2 },
      { date: "2026-12-23", hours: 1 },
    ]);
  });

  it("por data de conclusão: divide o total pelos dias úteis", () => {
    const days = spreadUntil(4, "2026-12-18", "2026-12-22", none);
    expect(days.map((d) => d.date)).toEqual(["2026-12-18", "2026-12-21", "2026-12-22"]);
    expect(days.every((d) => Math.round(d.hours * 60) === 80)).toBe(true);
  });

  it("replanejar troca só os blocos a partir do novo início e mantém a referência", () => {
    const first = buildPlan(
      { mode: "perDay", total: 4, start: "2026-12-17", perDay: 2 },
      none,
      null,
      NOW,
    );
    expect(first.originalTotal).toBe(4);
    const again = buildPlan(
      { mode: "perDay", total: 3, start: "2026-12-18", perDay: 1 },
      none,
      first,
      "2026-12-18T12:00:00Z",
    );
    expect(again.days).toEqual([
      { date: "2026-12-17", hours: 2 },
      { date: "2026-12-18", hours: 1 },
      { date: "2026-12-21", hours: 1 },
      { date: "2026-12-22", hours: 1 },
    ]);
    expect(again.originalTotal).toBe(4);
    expect(again.createdAt).toBe(NOW);
    expect(reference(task({ plan: again, estimateHours: 4 }))).toBe(4);
  });
});

describe("replanejar sem duplicar a carga (F01, teste de 21/12)", () => {
  const TODAY = "2026-12-21T15:00:00.000Z";
  const total = 8 + 5 / 60;
  const first = buildPlan(
    { mode: "perDay", total, start: "2027-01-11", perDay: 2 },
    none,
    null,
    TODAY,
  );
  const mins = (h: number) => Math.round(h * 60);

  it("8 h 5 min continuam 8 h 5 min ao replanejar para outra data, duas vezes", () => {
    expect(first.days.map((d) => d.date)).toEqual([
      "2027-01-11",
      "2027-01-12",
      "2027-01-13",
      "2027-01-14",
      "2027-01-15",
    ]);
    const ahead = futureHours(first, "2026-12-21");
    expect(mins(ahead)).toBe(485);
    const again = buildPlan(
      { mode: "perDay", total: ahead, start: "2027-01-18", perDay: 2 },
      none,
      first,
      TODAY,
    );
    expect(mins(sumDays(again.days))).toBe(485);
    expect(again.days[0]!.date).toBe("2027-01-18");
    const third = buildPlan(
      { mode: "perDay", total: futureHours(again, "2026-12-21"), start: "2027-01-11", perDay: 2 },
      none,
      again,
      TODAY,
    );
    expect(mins(sumDays(third.days))).toBe(485);
    expect(third.originalTotal).toBeCloseTo(total);
  });

  it("dias já passados ficam; o resto é reorganizado a partir de hoje", () => {
    const dec = buildPlan(
      { mode: "perDay", total, start: "2026-12-17", perDay: 2 },
      none,
      null,
      NOW,
    );
    // 17, 18 already happened on the 21st; 21, 22 and 23 are still ahead (4 h 5 min)
    const re = buildPlan(
      { mode: "perDay", total: futureHours(dec, "2026-12-21"), start: "2027-01-11", perDay: 2 },
      none,
      dec,
      TODAY,
    );
    expect(re.days.slice(0, 2).map((d) => d.date)).toEqual(["2026-12-17", "2026-12-18"]);
    expect(re.days.some((d) => d.date >= "2026-12-21" && d.date < "2027-01-11")).toBe(false);
    expect(mins(sumDays(re.days))).toBe(485);
  });

  it("mudar a data de trabalho leva os blocos junto, com as mesmas horas", () => {
    const moved = shiftPlan(first, "2027-01-25", none, TODAY);
    expect(moved.days.map((d) => d.date)).toEqual([
      "2027-01-25",
      "2027-01-26",
      "2027-01-27",
      "2027-01-28",
      "2027-01-29",
    ]);
    expect(moved.days.map((d) => mins(d.hours))).toEqual([120, 120, 120, 120, 5]);
    expect(moved.originalTotal).toBe(first.originalTotal);
  });
});

describe("previsto geral por etiquetas (F05) e correção da previsão (F04)", () => {
  it("tarefa simples: Criação 45 min + Revisão 5 min = 50 min previstos", () => {
    const t = task({
      estimateHours: 5 / 60,
      tagBaselines: { criacao: 0.75, revisao: 5 / 60, "*": 0.75 },
    });
    expect(Math.round(reference(t) * 60)).toBe(50);
  });
  it("acréscimos depois do primeiro play entram no previsto", () => {
    const t = task({ tagBaselines: { criacao: 0.75, "*": 1.25, "+": 0.5 } });
    expect(Math.round(reference(t) * 60)).toBe(75);
  });
  it("corrigir Criação de 45 para 25 min muda só a referência", () => {
    const t = task({ estimateHours: 0.75, tagBaselines: { criacao: 25 / 60, "*": 0.75 } });
    expect(Math.round(reference(t) * 60)).toBe(25);
  });
});

describe("previsão guardada no primeiro play (item 3)", () => {
  it("Criação: 45 min previstos continuam a referência depois de pautar mais 25 min", () => {
    let t = task({ estimateHours: 0.75 });
    const b1 = freezeBaselines(t, false, ["criacao"], "2026-12-17")!;
    expect(b1).toEqual({ criacao: 0.75, "*": 0.75 });
    // next day the pauta gets 25 more minutes to finish
    t = { ...t, tagBaselines: b1, estimateHours: 25 / 60 };
    expect(freezeBaselines(t, false, ["criacao"], "2026-12-18")).toBeNull();
    // another tag has its own reference
    const b2 = freezeBaselines(t, false, ["revisao"], "2026-12-18")!;
    expect(b2["revisao"]).toBeCloseTo(25 / 60);
    expect(b2["criacao"]).toBe(0.75);
  });

  it("subtarefa distribuída compara com o total; tarefa inteira só com o bloco do dia", () => {
    const plan = buildPlan(
      { mode: "perDay", total: 4, start: "2026-12-17", perDay: 2 },
      none,
      null,
      NOW,
    );
    const design = task({ parentId: "p", plan, estimateHours: 4 });
    expect(freezeBaselines(design, false, ["design"], "2026-12-17")!["design"]).toBe(4);
    const whole = task({ plan, estimateHours: 4 });
    expect(freezeBaselines(whole, false, ["criacao"], "2026-12-17")!["criacao"]).toBe(2);
    expect(hoursOnDay(design, false, "2026-12-18")).toBe(2);
  });
});

describe("tarefa com subtarefas (item 5)", () => {
  // apresentação: 10 h no total; conteúdo 3 h, criação 5 h, revisão 1 h, coordenação 1 h
  const main = task({ id: "p", estimateHours: 10, directHours: 1, workDate: "2026-12-17" });
  const steps = [3, 5, 1].map((h, i) =>
    task({ id: `s${i}`, parentId: "p", estimateHours: h, workDate: "2026-12-17" }),
  );

  it("a previsão geral continua 10 h e não soma com as etapas", () => {
    expect(overallForecast(main, steps)).toBe(10);
    expect(distributed(main, steps)).toBe(10);
  });

  it("só o trabalho direto ocupa a pauta da principal", () => {
    expect(pautaHours(main, true, "2026-12-14", "2026-12-20")).toBe(1);
    expect(pautaHours({ ...main, directHours: null }, true, "2026-12-14", "2026-12-20")).toBe(0);
    expect(steps.reduce((a, s) => a + pautaHours(s, false, "2026-12-14", "2026-12-20"), 0)).toBe(9);
  });

  it("sem previsão geral, usa o que foi distribuído", () => {
    expect(overallForecast({ ...main, estimateHours: 0 }, steps)).toBe(10);
  });

  it("o primeiro play na principal usa o trabalho direto, nunca a previsão geral", () => {
    expect(freezeBaselines(main, true, ["coord"], "2026-12-17")).toEqual({ coord: 1 });
  });
});

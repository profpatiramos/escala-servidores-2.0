import { useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { errorMessage, formatDate } from "@/lib/format";
import { monthlyBounds } from "@shared/monthlyReset";
import MonthlySchedulePrint from "@/components/MonthlySchedulePrint";
import {
  teamLetter,
  monthlyPrintColors,
  monthlyTeamName,
} from "@shared/monthlyTeams";
import {
  emptyMonthlyConfig,
  monthlyConfigSchema,
  monthlyPlan,
  MONTHLY_SLOTS,
  type MonthlyConfig,
} from "@shared/monthlySchedule";

const normalize = (value: string) =>
  value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export default function MonthlySchedule() {
  const utils = trpc.useUtils();
  const stored = trpc.monthlySchedule.config.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const servers = trpc.people.servers.list.useQuery({ includeInactive: false });
  const roles = trpc.availability.roles.list.useQuery({
    includeInactive: false,
  });
  const [draft, setDraft] = useState<MonthlyConfig | null>(null);
  const config = draft ?? stored.data ?? emptyMonthlyConfig();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<
    { date: string; time: string; id: number | null; message: string }[]
  >([]);
  const [year, monthNumber] = month.split("-").map(Number);
  const validMonth =
    Number.isInteger(year) &&
    year >= 2020 &&
    year <= 2100 &&
    monthNumber >= 1 &&
    monthNumber <= 12;
  const [choices, setChoices] = useState<Record<string, "GREEN" | "BLUE">>({});
  const [excluded, setExcluded] = useState<string[]>([]);
  const plan = validMonth
    ? monthlyPlan(year, monthNumber, config.fifth).map(item => ({
        ...item,
        color: choices[`${item.date}:${item.slot.id}`] ?? item.color,
      }))
    : [];
  const selectedPlan = plan.filter(
    item => !excluded.includes(`${item.date}:${item.slot.id}`)
  );
  const bounds = validMonth ? monthlyBounds(year, monthNumber) : null;
  const vacations = trpc.availability.vacations.list.useQuery({});
  const away = (vacations.data ?? []).filter(
    v => bounds && v.startDate <= bounds.to && v.endDate >= bounds.from
  );
  const [vacationServer, setVacationServer] = useState("");
  const [vacationEditServer, setVacationEditServer] = useState<number | null>(
    null
  );
  const removeVacation = trpc.availability.vacations.remove.useMutation({
    onSuccess: () => {
      void utils.availability.vacations.invalidate();
      void utils.monthlySchedule.printMonth.invalidate();
      toast.success(
        "Férias desmarcadas. As escalas já salvas podem ser revisadas."
      );
    },
    onError: error => toast.error(errorMessage(error)),
  });
  const createVacation = trpc.availability.vacations.create.useMutation({
    onSuccess: () => {
      void utils.availability.vacations.invalidate();
      void utils.monthlySchedule.printMonth.invalidate();
      setVacationServer("");
      toast.success("Servidor marcado em férias neste mês.");
    },
    onError: error => toast.error(errorMessage(error)),
  });
  const [resetReview, setResetReview] = useState<{
    month: string;
    rows: {
      id: number;
      date: string;
      time: string;
      title: string;
      blockedReason: string | null;
      published: boolean;
    }[];
  } | null>(null);
  const [resetIds, setResetIds] = useState<number[]>([]);
  const resetDrafts = trpc.monthlySchedule.resetDrafts.useMutation({
    onSuccess: (rows, input) => {
      if (input.ids) {
        setResetReview(null);
        setResetIds([]);
        setResult([]);
        void utils.schedules.invalidate();
        void utils.monthlySchedule.printMonth.invalidate();
        toast.success(
          `${input.ids.length} celebrações retiradas. Salve as equipes e gere o mês novamente.`
        );
      } else {
        setResetReview({
          month: `${input.year}-${String(input.month).padStart(2, "0")}`,
          rows,
        });
        setResetIds([]);
      }
    },
    onError: error => {
      setResetReview(null);
      toast.error(errorMessage(error));
    },
  });
  const [colorReview, setColorReview] = useState<{
    month: string;
    rows: {
      id: number;
      date: string;
      time: string;
      before: string;
      after: string;
    }[];
  } | null>(null);
  const reviewColors = trpc.monthlySchedule.reviewColors.useMutation({
    onSuccess: async (rows, input) => {
      const reviewedMonth = `${input.year}-${String(input.month).padStart(2, "0")}`;
      if (input.ids) {
        await utils.schedules.invalidate();
        void utils.monthlySchedule.printMonth.invalidate();
        setColorReview(null);
        toast.success(
          `${rows.length} etiquetas atualizadas. As alocações foram mantidas.`
        );
      } else setColorReview({ month: reviewedMonth, rows });
    },
    onError: error => toast.error(errorMessage(error)),
  });
  const save = trpc.monthlySchedule.save.useMutation({
    onSuccess: async () => {
      await utils.monthlySchedule.config.invalidate();
      setDraft(null);
      toast.success("Equipes salvas para os próximos meses.");
    },
    onError: e => toast.error(errorMessage(e)),
  });
  const generate = trpc.monthlySchedule.generate.useMutation({
    onSuccess: rows => {
      setResult(rows);
      void utils.monthlySchedule.printMonth.invalidate();
      void utils.schedules.celebrations.list.invalidate();
      toast.success(
        "Geração concluída. Revise os resultados antes de publicar."
      );
    },
    onError: e => toast.error(errorMessage(e)),
  });
  const working =
    busy || save.isPending || generate.isPending || resetDrafts.isPending;
  function changeMember(
    teamIndex: number,
    memberIndex: number,
    key: "serverId" | "parishRoleId",
    value: number
  ) {
    setDraft({
      ...config,
      teams: config.teams.map((team, i) =>
        i === teamIndex
          ? {
              ...team,
              members: team.members.map((member, j) =>
                j === memberIndex ? { ...member, [key]: value } : member
              ),
            }
          : team
      ),
    });
  }
  async function template() {
    setBusy(true);
    try {
      const { default: ExcelJS } = await import("exceljs");
      const book = new ExcelJS.Workbook();
      const sheet = book.addWorksheet("Equipes");
      sheet.addRow(["Equipe", "Celebração", "Servidor", "Função"]);
      config.teams.forEach(team => {
        const slot = MONTHLY_SLOTS.find(s => s.id === team.slot)!;
        if (!team.members.length)
          sheet.addRow([teamLetter(team.color), slot.label, "", ""]);
        team.members.forEach(member =>
          sheet.addRow([
            teamLetter(team.color),
            slot.label,
            servers.data?.find(s => s.id === member.serverId)?.name ?? "",
            roles.data?.find(r => r.id === member.parishRoleId)?.name ?? "",
          ])
        );
      });
      sheet.columns.forEach(c => {
        c.width = 35;
      });
      sheet.getRow(1).font = { bold: true };
      const help = book.addWorksheet("Instruções");
      help.addRow([
        "Preencha a aba Equipes. Uma linha por servidor e função. Use os nomes exatos dos cadastros abaixo.",
      ]);
      help.addRow([
        "A importação substitui a configuração das oito equipes na tela. Revise e clique em Salvar equipes.",
      ]);
      help.addRow([
        "Não inclua datas de nascimento, PINs ou dados dos responsáveis.",
      ]);
      const people = book.addWorksheet("Servidores cadastrados");
      people.addRow(["Nome"]);
      servers.data?.forEach(s => people.addRow([s.name]));
      people.getColumn(1).width = 55;
      const functions = book.addWorksheet("Funções cadastradas");
      functions.addRow(["Nome"]);
      roles.data?.forEach(r => functions.addRow([r.name]));
      functions.getColumn(1).width = 40;
      const buffer = await book.xlsx.writeBuffer();
      const url = URL.createObjectURL(
        new Blob([buffer], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "equipes-escala-mensal.xlsx";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function importFile(file: File) {
    setBusy(true);
    try {
      if (file.size > 10 * 1024 * 1024)
        throw new Error("Use uma planilha de até 10 MB.");
      const { default: ExcelJS } = await import("exceljs");
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await file.arrayBuffer());
      const sheet = book.getWorksheet("Equipes");
      if (!sheet) throw new Error("Use a aba Equipes do modelo Excel.");
      if (sheet.rowCount > 401)
        throw new Error("Importe até 400 integrantes por vez.");
      const headers = [1, 2, 3, 4].map(i =>
        normalize(sheet.getRow(1).getCell(i).text)
      );
      if (headers.join("|") !== "equipe|celebracao|servidor|funcao")
        throw new Error("Mantenha os cabeçalhos do modelo Excel.");
      const next = emptyMonthlyConfig();
      next.fifth = config.fifth;
      next.teams.forEach(team => {
        team.rolesEnabled =
          config.teams.find(t => t.slot === team.slot && t.color === team.color)
            ?.rolesEnabled ?? true;
      });
      let count = 0;
      sheet.eachRow((row, index) => {
        if (index === 1) return;
        const [color, slot, name, role] = [1, 2, 3, 4].map(i =>
          normalize(row.getCell(i).text)
        );
        if (!name && !role) return;
        const team = next.teams.find(
          t =>
            [
              normalize(teamLetter(t.color)!),
              normalize(t.color === "GREEN" ? "Verde" : "Azul"),
            ].includes(color) &&
            normalize(MONTHLY_SLOTS.find(s => s.id === t.slot)!.label) === slot
        );
        const foundServers = (servers.data ?? []).filter(
          s => normalize(s.name) === name
        );
        const foundRoles = (roles.data ?? []).filter(
          r => normalize(r.name) === role
        );
        if (
          !team ||
          foundServers.length !== 1 ||
          (role && foundRoles.length !== 1)
        )
          throw new Error(
            `Linha ${index}: confira equipe, celebração, servidor e função. Nomes precisam corresponder a um único cadastro.`
          );
        team.members.push({
          serverId: foundServers[0].id,
          parishRoleId: foundRoles[0]?.id ?? 0,
        });
        count++;
      });
      if (!count) throw new Error("Nenhum integrante preenchido na planilha.");
      setDraft(monthlyConfigSchema.parse(next));
      toast.success(
        `${count} integrantes carregados. Revise e salve as equipes.`
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  if (stored.isLoading || servers.isLoading || roles.isLoading)
    return <p>Carregando equipes…</p>;
  if (stored.isError || servers.isError || roles.isError)
    return (
      <div role="alert">
        Não foi possível carregar os cadastros.{" "}
        <Button
          onClick={() => {
            void stored.refetch();
            void servers.refetch();
            void roles.refetch();
          }}
        >
          Tentar novamente
        </Button>
      </div>
    );
  return (
    <div className="space-y-6">
      <Dialog
        open={vacationEditServer !== null}
        onOpenChange={open => {
          if (!open) setVacationEditServer(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Férias ·{" "}
              {servers.data?.find(s => s.id === vacationEditServer)?.name}
            </DialogTitle>
            <DialogDescription>
              Confira o período antes de desmarcar. A remoção vale para todo o
              período indicado, inclusive se atravessar outros meses. As escalas
              já salvas não serão alteradas.
            </DialogDescription>
          </DialogHeader>
          {away
            .filter(v => v.serverId === vacationEditServer)
            .map(v => (
              <div
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded border p-3"
              >
                <span>
                  {formatDate(v.startDate)} a {formatDate(v.endDate)}
                </span>
                <Button
                  variant="outline"
                  disabled={removeVacation.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Desmarcar as férias de ${v.serverName}, de ${formatDate(v.startDate)} a ${formatDate(v.endDate)}?`
                      )
                    )
                      removeVacation.mutate({ id: v.id });
                  }}
                >
                  Desmarcar férias
                </Button>
              </div>
            ))}
          {!away.some(v => v.serverId === vacationEditServer) && (
            <p>Sem férias registradas neste mês.</p>
          )}
        </DialogContent>
      </Dialog>
      <Card>
        <CardContent className="space-y-3 p-4">
          <h2 className="font-semibold">Revisar cores de celebrações salvas</h2>
          <p className="text-sm text-muted-foreground">
            Compara as etiquetas do mês selecionado ({month}) com o rodízio. As
            alocações dos servidores não são alteradas.
          </p>
          <Button
            variant="outline"
            disabled={!validMonth || reviewColors.isPending}
            onClick={() => reviewColors.mutate({ year, month: monthNumber })}
          >
            Conferir etiquetas
          </Button>
          {colorReview?.month === month &&
            (colorReview.rows.length ? (
              <>
                <ul className="space-y-1 text-sm">
                  {colorReview.rows.map(row => (
                    <li key={row.id}>
                      {formatDate(row.date)} às {row.time}: {row.before} →{" "}
                      {row.after}
                    </li>
                  ))}
                </ul>
                <Button
                  disabled={reviewColors.isPending}
                  onClick={() =>
                    reviewColors.mutate({
                      year,
                      month: monthNumber,
                      ids: colorReview.rows.map(row => row.id),
                    })
                  }
                >
                  Corrigir {colorReview.rows.length} etiquetas
                </Button>
              </>
            ) : (
              <p className="text-sm">
                Nenhuma etiqueta da Escala Mensal precisa de correção neste mês.
              </p>
            ))}
        </CardContent>
      </Card>
      <header>
        <h1 className="text-2xl font-semibold">Escala mensal</h1>
        <p className="text-sm text-muted-foreground">
          Duas equipes por horário, A e B. As cores identificam os horários.
          Gere rascunhos, revise e publique em Celebrações.
        </p>
      </header>
      <Card>
        <CardContent className="space-y-4 p-5">
          <h2 className="font-semibold">1. Configure as equipes</h2>
          <p className="text-sm">
            Sábado 19h: amarelo. Domingo 8h: verde. Domingo 10h: laranja.
            Domingo 19h: azul. Equipe A no primeiro e terceiro fins de semana; B
            no segundo e quarto. Aos domingos às 10h, A nos dois primeiros e B
            nos dois últimos. Você pode escolher outra equipe para cada data
            antes de gerar. As equipes já cadastradas foram mantidas: a antiga
            verde corresponde à A e a antiga azul à B.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              disabled={working}
              onClick={() => void template()}
            >
              Baixar modelo Excel
            </Button>
            <Label htmlFor="monthly-excel">Importar equipes do Excel</Label>
            <Input
              id="monthly-excel"
              className="max-w-xs"
              type="file"
              accept=".xlsx"
              disabled={working}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) void importFile(file);
                e.target.value = "";
              }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Os nomes devem existir em Servidores e Funções. A importação
            substitui as equipes na tela; só é gravada ao salvar.
          </p>
          <div className="space-y-3 rounded-lg border p-4">
            <h3 className="font-medium">Refazer celebrações geradas</h3>
            <p className="text-sm text-muted-foreground">
              Marque apenas as celebrações que deseja refazer. Publicadas sem
              respostas ou registros de participação também podem ser retiradas,
              com confirmação e aviso aos participantes. Os registros retirados
              ficam cancelados no histórico. Depois salve as equipes alteradas e
              gere novamente.
            </p>
            <Button
              variant="outline"
              disabled={working || !validMonth}
              onClick={() => resetDrafts.mutate({ year, month: monthNumber })}
            >
              Conferir celebrações para refazer
            </Button>
            {resetReview?.month === month && (
              <div className="space-y-2">
                {resetReview.rows.length === 0 && (
                  <p className="text-sm">
                    Nenhuma celebração mensal ativa encontrada.
                  </p>
                )}
                {resetReview.rows.map(row => (
                  <label
                    key={row.id}
                    className="flex items-start gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      disabled={!!row.blockedReason || working}
                      checked={resetIds.includes(row.id)}
                      onChange={event =>
                        setResetIds(ids =>
                          event.target.checked
                            ? [...ids, row.id]
                            : ids.filter(id => id !== row.id)
                        )
                      }
                    />
                    <span>
                      {formatDate(row.date)} · {row.time.slice(0, 5)} —{" "}
                      {row.title}
                      {row.published && !row.blockedReason && (
                        <span className="block text-amber-800 dark:text-amber-200">
                          Publicada — participantes serão avisados da retirada.
                        </span>
                      )}
                      {row.blockedReason && (
                        <span className="block text-muted-foreground">
                          {row.blockedReason}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
                {resetIds.length > 0 && (
                  <Button
                    variant="destructive"
                    disabled={working}
                    onClick={() => {
                      const publishedCount = resetReview.rows.filter(
                        row => resetIds.includes(row.id) && row.published
                      ).length;
                      if (
                        window.confirm(
                          `Retirar ${resetIds.length} celebrações de ${month}?${publishedCount ? ` Inclui ${publishedCount} escala(s) publicada(s): elas sairão da visão dos servidores e os participantes serão avisados.` : ""} As alocações serão canceladas e o histórico será preservado. Depois será necessário gerar e publicar novamente.`
                        )
                      )
                        resetDrafts.mutate({
                          year,
                          month: monthNumber,
                          ids: resetIds,
                          confirmPublished: publishedCount > 0,
                        });
                    }}
                  >
                    Retirar {resetIds.length} celebrações selecionadas
                  </Button>
                )}
              </div>
            )}
          </div>
          <fieldset disabled={working} className="grid gap-4 2xl:grid-cols-2">
            {config.teams.map((team, index) => (
              <section
                key={`${team.slot}:${team.color}`}
                className="space-y-3 rounded-lg border p-4"
                style={{
                  borderColor:
                    monthlyPrintColors[
                      MONTHLY_SLOTS.find(s => s.id === team.slot)!.printColor
                    ].border,
                  borderLeftWidth: 6,
                }}
              >
                <h3 className="font-medium">
                  {MONTHLY_SLOTS.find(s => s.id === team.slot)?.label} ·{" "}
                  {monthlyTeamName(
                    MONTHLY_SLOTS.find(s => s.id === team.slot)!.printColor,
                    teamLetter(team.color)
                  )}
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-pressed={team.rolesEnabled}
                  onClick={() =>
                    setDraft({
                      ...config,
                      teams: config.teams.map((t, i) =>
                        i === index
                          ? { ...t, rolesEnabled: !t.rolesEnabled }
                          : t
                      ),
                    })
                  }
                >
                  {team.rolesEnabled
                    ? "Desabilitar funções"
                    : "Habilitar funções"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {team.rolesEnabled
                    ? "Funções habilitadas: escolha a atribuição de cada servidor."
                    : "Funções desabilitadas: a próxima geração usará função não definida. As escolhas anteriores ficam guardadas para reativar."}{" "}
                  Salve as equipes para aplicar.
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <thead>
                      <tr>
                        <th className="p-2">Servidor</th>
                        {team.rolesEnabled && <th className="p-2">Função</th>}
                        <th className="p-2">Observações</th>
                        <th className="p-2">
                          <span className="sr-only">Ações</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {team.members.map((member, j) => (
                        <tr key={j} className="border-t">
                          <td className="p-1">
                            <select
                              aria-label={`Servidor ${j + 1} da equipe ${index + 1}`}
                              className="w-full min-w-[160px] rounded border bg-background p-2 text-sm"
                              value={member.serverId || ""}
                              onChange={e =>
                                changeMember(
                                  index,
                                  j,
                                  "serverId",
                                  Number(e.target.value)
                                )
                              }
                            >
                              <option value="">Servidor</option>
                              {servers.data?.map(s => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          {team.rolesEnabled && (
                            <td className="p-1">
                              <select
                                aria-label={`Função ${j + 1} da equipe ${index + 1}`}
                                className="w-full min-w-[120px] rounded border bg-background p-2 text-sm"
                                value={member.parishRoleId || ""}
                                onChange={e =>
                                  changeMember(
                                    index,
                                    j,
                                    "parishRoleId",
                                    Number(e.target.value)
                                  )
                                }
                              >
                                <option value="">Não definida</option>
                                {roles.data?.map(r => (
                                  <option key={r.id} value={r.id}>
                                    {r.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                          )}
                          <td className="p-2">
                            {away.some(v => v.serverId === member.serverId) ? (
                              <button
                                type="button"
                                className="whitespace-nowrap rounded bg-amber-100 px-2 py-1 text-xs font-medium text-amber-950 underline"
                                aria-label={`Gerenciar férias de ${servers.data?.find(s => s.id === member.serverId)?.name ?? "servidor"}`}
                                onClick={() =>
                                  setVacationEditServer(member.serverId)
                                }
                              >
                                🌴 Em férias · Desmarcar
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="p-1">
                            <Button
                              variant="ghost"
                              aria-label={`Remover integrante ${j + 1} da equipe ${index + 1}`}
                              onClick={() =>
                                setDraft({
                                  ...config,
                                  teams: config.teams.map((t, i) =>
                                    i === index
                                      ? {
                                          ...t,
                                          members: t.members.filter(
                                            (_, k) => k !== j
                                          ),
                                        }
                                      : t
                                  ),
                                })
                              }
                            >
                              Remover
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={team.members.length >= 50}
                  onClick={() =>
                    setDraft({
                      ...config,
                      teams: config.teams.map((t, i) =>
                        i === index
                          ? {
                              ...t,
                              members: [
                                ...t.members,
                                { serverId: 0, parishRoleId: 0 },
                              ],
                            }
                          : t
                      ),
                    })
                  }
                >
                  Adicionar integrante
                </Button>
              </section>
            ))}
          </fieldset>
          <Label htmlFor="monthly-fifth">Quinto fim de semana</Label>
          <select
            id="monthly-fifth"
            className="rounded border bg-background p-2"
            disabled={working}
            value={config.fifth}
            onChange={e =>
              setDraft({
                ...config,
                fifth: e.target.value as MonthlyConfig["fifth"],
              })
            }
          >
            <option value="MANUAL">Escolher equipe manualmente</option>
            <option value="GREEN">Equipe A</option>
            <option value="BLUE">Equipe B</option>
          </select>
          <div>
            <Button
              disabled={
                working || !monthlyConfigSchema.safeParse(config).success
              }
              onClick={() => save.mutate(config)}
            >
              {save.isPending ? "Salvando…" : "Salvar equipes"}
            </Button>
            {draft && (
              <span className="ml-3 text-sm">Há alterações não salvas.</span>
            )}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-4 p-5">
          <h2 className="font-semibold">
            2. Confira o mês e gere os rascunhos
          </h2>
          <Label htmlFor="monthly-month">Mês e ano</Label>
          <Input
            id="monthly-month"
            type="month"
            min="2020-01"
            max="2100-12"
            className="max-w-xs"
            value={month}
            disabled={working}
            onChange={e => {
              setMonth(e.target.value);
              setChoices({});
              setExcluded([]);
              setResult([]);
            }}
          />
          <p className="text-sm">
            {selectedPlan.length} de {plan.length} celebrações selecionadas.
            Marque apenas as datas e horários que deseja gerar. Horários de
            término sugeridos: 1h15 após o início. Ajuste na revisão. Festas e
            celebrações extras podem ser incluídas em{" "}
            <Link href="/celebracoes" className="underline">
              Celebrações
            </Link>
            .
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={working || !plan.length}
              onClick={() => setExcluded([])}
            >
              Marcar todas
            </Button>
            <Button
              variant="outline"
              disabled={working || !plan.length}
              onClick={() =>
                setExcluded(plan.map(item => `${item.date}:${item.slot.id}`))
              }
            >
              Desmarcar todas
            </Button>
          </div>
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th>
                    <span className="sr-only">Incluir celebração</span>
                  </th>
                  <th>Data</th>
                  <th>Horário</th>
                  <th>Equipe</th>
                  <th>Integrantes</th>
                </tr>
              </thead>
              <tbody>
                {plan.map(item => (
                  <tr key={`${item.date}:${item.slot.id}`} className="border-t">
                    <td className="pr-3">
                      <input
                        type="checkbox"
                        aria-label={`Incluir ${formatDate(item.date)} às ${item.slot.startTime}`}
                        checked={
                          !excluded.includes(`${item.date}:${item.slot.id}`)
                        }
                        disabled={working}
                        onChange={event => {
                          const key = `${item.date}:${item.slot.id}`;
                          setExcluded(current =>
                            event.target.checked
                              ? current.filter(value => value !== key)
                              : [...current, key]
                          );
                        }}
                      />
                    </td>
                    <td className="py-2">{formatDate(item.date)}</td>
                    <td>{item.slot.startTime}</td>
                    <td>
                      <select
                        aria-label={`Equipe de ${formatDate(item.date)} às ${item.slot.startTime}`}
                        className="rounded border bg-background p-1"
                        disabled={working}
                        value={item.color ?? ""}
                        onChange={event =>
                          setChoices(current => ({
                            ...current,
                            [`${item.date}:${item.slot.id}`]: event.target
                              .value as "GREEN" | "BLUE",
                          }))
                        }
                      >
                        {!item.color && (
                          <option value="">Escolher equipe</option>
                        )}
                        <option value="GREEN">
                          {monthlyTeamName(item.slot.printColor, "A")}
                        </option>
                        <option value="BLUE">
                          {monthlyTeamName(item.slot.printColor, "B")}
                        </option>
                      </select>
                    </td>
                    <td>
                      {config.teams.find(
                        t => t.slot === item.slot.id && t.color === item.color
                      )?.members.length ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button
            disabled={
              working ||
              !validMonth ||
              !selectedPlan.length ||
              draft !== null ||
              !config.teams.some(t => t.members.length)
            }
            onClick={() =>
              generate.mutate({
                year,
                month: monthNumber,
                selected: selectedPlan.map(item => ({
                  date: item.date,
                  slot: item.slot.id,
                })),
                choices: selectedPlan.flatMap(item =>
                  item.color
                    ? [
                        {
                          date: item.date,
                          slot: item.slot.id,
                          color: item.color,
                        },
                      ]
                    : []
                ),
              })
            }
          >
            {generate.isPending
              ? "Gerando rascunhos…"
              : "Gerar celebrações selecionadas"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Celebrações já existentes na mesma data e horário serão preservadas.
            Nenhuma escala será publicada automaticamente.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-3 p-5">
          <h2 className="font-semibold">Servidores em férias · {month}</h2>
          <p className="text-sm text-muted-foreground">
            A coluna Observações indica “🌴 Em férias”. Ao gerar, ele não será
            escalado nas datas de férias. Esta marcação vale para o mês
            selecionado; para ajustar datas ou retirar um período, use{" "}
            <Link href="/disponibilidade" className="underline">
              Disponibilidade → Férias
            </Link>
            . Escalas já salvas precisam ser revisadas.
          </p>
          <Label htmlFor="vacation-server">Servidor</Label>
          <select
            id="vacation-server"
            className="h-10 w-full rounded-md border bg-background px-3"
            value={vacationServer}
            onChange={event => setVacationServer(event.target.value)}
          >
            <option value="">Selecione o servidor</option>
            {(servers.data ?? []).map(server => (
              <option key={server.id} value={server.id}>
                {server.name}
              </option>
            ))}
          </select>
          <Button
            variant="outline"
            disabled={
              !bounds ||
              !vacationServer ||
              createVacation.isPending ||
              away.some(v => v.serverId === Number(vacationServer)) ||
              vacations.isLoading
            }
            onClick={() =>
              bounds &&
              createVacation.mutate({
                serverId: Number(vacationServer),
                startDate: bounds.from,
                endDate: bounds.to,
                reason: "Férias — escala mensal",
              })
            }
          >
            Marcar em férias neste mês
          </Button>
          {away.some(v => v.serverId === Number(vacationServer)) && (
            <Button
              variant="outline"
              onClick={() => setVacationEditServer(Number(vacationServer))}
            >
              Desmarcar férias do servidor selecionado
            </Button>
          )}
          <p className="text-sm text-muted-foreground">
            A indicação “🌴 Em férias” aparece na coluna Observações da equipe e da
            impressão.
          </p>
        </CardContent>
      </Card>
      {validMonth && (
        <MonthlySchedulePrint key={month} year={year} month={monthNumber} />
      )}
      {!!result.length && (
        <Card>
          <CardContent className="space-y-3 p-5">
            <h2 className="font-semibold">3. Revise os resultados</h2>
            {result.map((row, i) => (
              <div key={i} className="border-t py-2 text-sm">
                <strong>
                  {formatDate(row.date)} · {row.time}
                </strong>
                <p>{row.message}</p>
                {row.id && (
                  <Link
                    className="text-primary underline"
                    href={`/celebracoes/${row.id}`}
                  >
                    Abrir e revisar escala
                  </Link>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** Agenda de celebrações e ponto de entrada para montar cada escala. */
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { CalendarDays, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import CelebrationTeamBadge from "@/components/CelebrationTeamBadge";
import MonthlySchedulePrint from "@/components/MonthlySchedulePrint";
import { ScheduleStatusBadge } from "@/pages/Dashboard";
import { errorMessage, formatDateLong, formatTime } from "@/lib/format";
import { trpc } from "@/lib/trpc";

import type { CelebrationType } from "@shared/domain";

const CELEBRATION_TYPE_OPTIONS: Array<{
  value: CelebrationType;
  label: string;
}> = [
  { value: "SUNDAY_MASS", label: "Missa dominical" },
  { value: "WEEKDAY_MASS", label: "Missa de semana" },
  { value: "SOLEMNITY", label: "Solenidade" },
  { value: "PROCESSION", label: "Procissão" },
  { value: "WEDDING", label: "Casamento" },
  { value: "FUNERAL", label: "Exéquias" },
  { value: "ADORATION", label: "Adoração" },
  { value: "OTHER", label: "Outra" },
];

function isoDate(offsetDays: number) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function Celebrations() {
  const utils = trpc.useUtils();
  const [from, setFrom] = useState(() => isoDate(0));
  const [to, setTo] = useState(() => isoDate(60));
  const [createOpen, setCreateOpen] = useState(false);
  const [showCancelled, setShowCancelled] = useState(false);
  const [printMonth, setPrintMonth] = useState(() => isoDate(0).slice(0, 7));
  const [printYear, printMonthNumber] = printMonth.split("-").map(Number);
  const validPrintMonth =
    /^\d{4}-\d{2}$/.test(printMonth) &&
    printYear >= 2020 &&
    printYear <= 2100 &&
    printMonthNumber >= 1 &&
    printMonthNumber <= 12;
  const [publishTarget, setPublishTarget] = useState<{
    id: number;
    title: string;
    date: string;
    time: string;
  } | null>(null);
  const [publishIssues, setPublishIssues] = useState<string[]>([]);
  const [unpublishTarget, setUnpublishTarget] =
    useState<typeof publishTarget>(null);
  const unpublish = trpc.schedules.setStatus.useMutation({
    onSuccess: () => {
      void utils.invalidate();
      setUnpublishTarget(null);
      toast.success(
        "Escala despublicada e disponível para edição. Os participantes foram avisados."
      );
    },
    onError: error => toast.error(errorMessage(error)),
  });
  const publish = trpc.schedules.setStatus.useMutation({
    onSuccess: result => {
      if (!result.published) {
        setPublishIssues(
          result.validation?.blocking.map(issue => issue.message) ?? [
            "Revise a escala antes de publicar.",
          ]
        );
        return;
      }
      void utils.invalidate();
      setPublishTarget(null);
      toast.success("Escala publicada. Os participantes foram avisados.");
    },
    onError: error => setPublishIssues([errorMessage(error)]),
  });
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    title: string;
    date: string;
    time: string;
    published: boolean;
  } | null>(null);
  const remove = trpc.schedules.celebrations.remove.useMutation({
    onSuccess: () => {
      void utils.schedules.invalidate();
      void utils.monthlySchedule.printMonth.invalidate();
      setDeleteTarget(null);
      toast.success(
        "Celebração excluída da lista e preservada no histórico de canceladas."
      );
    },
    onError: error => toast.error(errorMessage(error)),
  });
  const [copy, setCopy] = useState<{
    id: number;
    title: string;
    date: string;
    startTime: string;
    endTime: string;
  } | null>(null);
  const duplicate = trpc.schedules.celebrations.duplicate.useMutation({
    onSuccess: () => {
      void utils.schedules.celebrations.list.invalidate();
      setCopy(null);
      toast.success("Celebração duplicada com escala em rascunho.");
    },
    onError: error => toast.error(errorMessage(error)),
  });

  const [form, setForm] = useState({
    title: "",
    celebrationType: "SUNDAY_MASS" as CelebrationType,
    date: isoDate(7),
    startTime: "19:00",
    // O backend exige término para poder detectar sobreposição de horários.
    endTime: "20:15",
    location: "",
  });

  const range = useMemo(() => ({ from, to }), [from, to]);
  const list = trpc.schedules.celebrations.list.useQuery(range);

  const create = trpc.schedules.celebrations.create.useMutation({
    onSuccess: () => {
      void utils.schedules.celebrations.list.invalidate();
      setCreateOpen(false);
      toast.success("Celebração cadastrada. A escala começa como rascunho.");
    },
    onError: error => toast.error(errorMessage(error)),
  });

  const items = (list.data ?? []).filter(
    item => showCancelled || item.status !== "CANCELLED"
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Celebrações</h1>
          <p className="text-sm text-muted-foreground">
            Cadastre as celebrações e monte a escala de cada uma.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} className="gap-2">
          <Plus className="h-4 w-4" />
          Nova celebração
        </Button>
      </header>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 p-5">
          <div className="space-y-1.5">
            <Label htmlFor="from" className="text-xs">
              De
            </Label>
            <Input
              id="from"
              type="date"
              value={from}
              onChange={event => setFrom(event.target.value)}
              className="w-auto"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="to" className="text-xs">
              Até
            </Label>
            <Input
              id="to"
              type="date"
              value={to}
              onChange={event => setTo(event.target.value)}
              className="w-auto"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={event => setShowCancelled(event.target.checked)}
            />
            Mostrar canceladas
          </label>
          <p className="ml-auto text-sm text-muted-foreground">
            {items.length} {items.length === 1 ? "celebração" : "celebrações"}{" "}
            no período
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-5">
          <Label htmlFor="celebrations-print-month">
            Mês de referência da impressão
          </Label>
          <Input
            id="celebrations-print-month"
            type="month"
            min="2020-01"
            max="2100-12"
            className="w-auto"
            value={printMonth}
            onChange={event => setPrintMonth(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            O mês de referência preenche as datas iniciais da impressão. Ajuste
            Data inicial e Data final abaixo para imprimir outro período,
            inclusive entre meses. Essas datas são independentes do filtro da
            lista.
          </p>
          {validPrintMonth && (
            <MonthlySchedulePrint
              key={printMonth}
              year={printYear}
              month={printMonthNumber}
            />
          )}
        </CardContent>
      </Card>

      {list.isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map(i => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <CalendarDays className="h-8 w-8 text-muted-foreground" />
            <div>
              <p className="font-medium">Nenhuma celebração no período</p>
              <p className="text-sm text-muted-foreground">
                Ajuste as datas do filtro ou cadastre uma nova celebração.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {items.map(celebration => (
            <div
              key={celebration.id}
              className="flex flex-wrap items-center gap-2"
            >
              <Link
                href={`/celebracoes/${celebration.id}`}
                className="block min-w-0 flex-1 rounded-lg border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{celebration.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatDateLong(celebration.date)} às{" "}
                      {formatTime(celebration.startTime)}
                      {celebration.location ? ` · ${celebration.location}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {celebration.status === "CANCELLED" && (
                      <span className="rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive">
                        Celebração cancelada
                      </span>
                    )}
                    <CelebrationTeamBadge
                      color={celebration.teamColor}
                      group={celebration.teamGroup}
                    />
                    <ScheduleStatusBadge status={celebration.scheduleStatus} />
                  </div>
                </div>
              </Link>
              <Button
                variant="outline"
                onClick={() =>
                  setCopy({
                    id: celebration.id,
                    title: celebration.title,
                    date: celebration.date,
                    startTime: celebration.startTime.slice(0, 5),
                    endTime: celebration.endTime.slice(0, 5),
                  })
                }
              >
                Duplicar
              </Button>
              {celebration.status === "SCHEDULED" && (
                <Button
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  aria-label={`Excluir ${celebration.title} de ${formatDateLong(celebration.date)} às ${formatTime(celebration.startTime)}`}
                  onClick={() =>
                    setDeleteTarget({
                      id: celebration.id,
                      title: celebration.title,
                      date: celebration.date,
                      time: celebration.startTime,
                      published: celebration.scheduleStatus === "PUBLISHED",
                    })
                  }
                >
                  Excluir
                </Button>
              )}
              {celebration.status === "SCHEDULED" &&
                ["DRAFT", "PROPOSED", "UNDER_REVIEW"].includes(
                  celebration.scheduleStatus ?? ""
                ) && (
                  <Button
                    disabled={publish.isPending}
                    onClick={() => {
                      setPublishIssues([]);
                      setPublishTarget({
                        id: celebration.id,
                        title: celebration.title,
                        date: celebration.date,
                        time: celebration.startTime,
                      });
                    }}
                  >
                    Publicar
                  </Button>
                )}
              {celebration.status === "SCHEDULED" &&
                celebration.scheduleStatus === "PUBLISHED" && (
                  <Button
                    variant="outline"
                    disabled={unpublish.isPending}
                    onClick={() =>
                      setUnpublishTarget({
                        id: celebration.id,
                        title: celebration.title,
                        date: celebration.date,
                        time: celebration.startTime,
                      })
                    }
                  >
                    Despublicar
                  </Button>
                )}
            </div>
          ))}
        </div>
      )}

      <Dialog
        open={unpublishTarget !== null}
        onOpenChange={open => {
          if (!open && !unpublish.isPending) setUnpublishTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Despublicar esta escala?</DialogTitle>
            <DialogDescription>
              {unpublishTarget?.title} ·{" "}
              {unpublishTarget && formatDateLong(unpublishTarget.date)} às{" "}
              {unpublishTarget && formatTime(unpublishTarget.time)}. A escala
              voltará a rascunho e ficará fora da lista de escalas publicadas
              dos servidores e responsáveis até ser publicada novamente. A
              equipe atual, confirmações, presenças e pontos registrados serão
              preservados. Os participantes receberão um aviso de que a escala
              está em edição.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={unpublish.isPending}
              onClick={() => setUnpublishTarget(null)}
            >
              Voltar
            </Button>
            <Button
              disabled={unpublish.isPending || !unpublishTarget}
              onClick={() =>
                unpublishTarget &&
                unpublish.mutate({
                  celebrationId: unpublishTarget.id,
                  status: "DRAFT",
                })
              }
            >
              {unpublish.isPending
                ? "Despublicando…"
                : "Confirmar despublicação"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={publishTarget !== null}
        onOpenChange={open => {
          if (!open && !publish.isPending) setPublishTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publicar escala?</DialogTitle>
            <DialogDescription>
              {publishTarget?.title} ·{" "}
              {publishTarget && formatDateLong(publishTarget.date)} às{" "}
              {publishTarget && formatTime(publishTarget.time)}. A publicação
              usa os integrantes já salvos, valida os impedimentos e avisa os
              servidores e responsáveis.
            </DialogDescription>
          </DialogHeader>
          {publishIssues.length > 0 && (
            <div role="alert" className="space-y-2 text-sm text-destructive">
              <p>Resolva os impedimentos antes de publicar:</p>
              <ul className="list-disc pl-5">
                {publishIssues.map((issue, index) => (
                  <li key={index}>{issue}</li>
                ))}
              </ul>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={publish.isPending}
              onClick={() => setPublishTarget(null)}
            >
              Voltar
            </Button>
            {publishTarget && (
              <Button variant="outline" asChild>
                <Link href={`/celebracoes/${publishTarget.id}`}>
                  Abrir e revisar escala
                </Link>
              </Button>
            )}
            <Button
              disabled={publish.isPending || !publishTarget}
              onClick={() =>
                publishTarget &&
                publish.mutate({
                  celebrationId: publishTarget.id,
                  status: "PUBLISHED",
                })
              }
            >
              {publish.isPending ? "Publicando…" : "Confirmar publicação"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={open => {
          if (!open && !remove.isPending) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir celebração?</DialogTitle>
            <DialogDescription>
              {deleteTarget?.title} ·{" "}
              {deleteTarget && formatDateLong(deleteTarget.date)} às{" "}
              {deleteTarget && formatTime(deleteTarget.time)}. A celebração e
              suas alocações serão canceladas e sairão da lista principal. O
              histórico será preservado em Mostrar canceladas.
              {deleteTarget?.published &&
                " Esta escala está publicada: ela sairá da visão dos servidores e os participantes serão avisados."}{" "}
              Registros com respostas ou participação não podem ser excluídos
              por esta ação.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={remove.isPending}
              onClick={() => setDeleteTarget(null)}
            >
              Voltar
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending || !deleteTarget}
              onClick={() =>
                deleteTarget &&
                remove.mutate({
                  id: deleteTarget.id,
                  confirmPublished: deleteTarget.published,
                })
              }
            >
              {remove.isPending ? "Excluindo…" : "Confirmar exclusão"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Nova celebração</DialogTitle>
            <DialogDescription>
              Depois de criar, defina as funções necessárias e monte a escala.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="title">Título</Label>
              <Input
                id="title"
                placeholder="Missa dominical das 19h"
                value={form.title}
                onChange={event =>
                  setForm({ ...form, title: event.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="type">Tipo</Label>
              <Select
                value={form.celebrationType}
                onValueChange={value =>
                  setForm({
                    ...form,
                    celebrationType: value as CelebrationType,
                  })
                }
              >
                <SelectTrigger id="type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CELEBRATION_TYPE_OPTIONS.map(type => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="date">Data</Label>
              <Input
                id="date"
                type="date"
                value={form.date}
                onChange={event =>
                  setForm({ ...form, date: event.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="startTime">Início</Label>
              <Input
                id="startTime"
                type="time"
                value={form.startTime}
                onChange={event =>
                  setForm({ ...form, startTime: event.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="endTime">Término</Label>
              <Input
                id="endTime"
                type="time"
                value={form.endTime}
                onChange={event =>
                  setForm({ ...form, endTime: event.target.value })
                }
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="location">Local (opcional)</Label>
              <Input
                id="location"
                placeholder="Igreja Matriz"
                value={form.location}
                onChange={event =>
                  setForm({ ...form, location: event.target.value })
                }
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() =>
                create.mutate({
                  title: form.title.trim(),
                  celebrationType: form.celebrationType,
                  date: form.date,
                  startTime: form.startTime,
                  endTime: form.endTime,
                  location:
                    form.location.trim().length > 0
                      ? form.location.trim()
                      : null,
                })
              }
              disabled={
                create.isPending ||
                form.title.trim().length < 3 ||
                form.endTime.length === 0
              }
            >
              {create.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Criar celebração
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={copy !== null}
        onOpenChange={value => {
          if (!value && !duplicate.isPending) setCopy(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Duplicar celebração</DialogTitle>
            <DialogDescription>
              {copy?.title} — serão copiadas as funções e quantidades
              necessárias. A nova escala começa vazia, em rascunho, sem
              confirmações nem presenças.
            </DialogDescription>
          </DialogHeader>
          {copy && (
            <>
              <Label htmlFor="copyDate">Nova data</Label>
              <Input
                id="copyDate"
                type="date"
                value={copy.date}
                onChange={event =>
                  setCopy({ ...copy, date: event.target.value })
                }
              />
              <Label htmlFor="copyStart">Início</Label>
              <Input
                id="copyStart"
                type="time"
                value={copy.startTime}
                onChange={event =>
                  setCopy({ ...copy, startTime: event.target.value })
                }
              />
              <Label htmlFor="copyEnd">Término</Label>
              <Input
                id="copyEnd"
                type="time"
                value={copy.endTime}
                onChange={event =>
                  setCopy({ ...copy, endTime: event.target.value })
                }
              />
              <Button
                disabled={
                  duplicate.isPending ||
                  !copy.date ||
                  !copy.startTime ||
                  !copy.endTime
                }
                onClick={() =>
                  duplicate.mutate({
                    id: copy.id,
                    date: copy.date,
                    startTime: copy.startTime,
                    endTime: copy.endTime,
                  })
                }
              >
                {duplicate.isPending ? "Duplicando…" : "Criar cópia"}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

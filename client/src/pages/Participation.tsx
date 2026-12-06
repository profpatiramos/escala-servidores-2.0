import { useEffect, useState } from "react";
import { useSession } from "@/contexts/SessionContext";
import { attendanceValidationOpen } from "@shared/attendanceAccess";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  errorMessage,
  formatDate,
  formatDateTime,
  formatTime,
} from "@/lib/format";
import SubstitutionBoard from "@/components/SubstitutionBoard";
export default function Participation() {
  const { isManager } = useSession();
  const utils = trpc.useUtils();
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  const celebrations = trpc.participation.attendanceCelebrations.useQuery();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const [extraOpen, setExtraOpen] = useState(false);
  const [extraServer, setExtraServer] = useState("");
  const [extraRole, setExtraRole] = useState("0");
  const [extraReason, setExtraReason] = useState("");
  const options = trpc.participation.extraOptions.useQuery(undefined, {
    enabled: extraOpen,
  });
  const registerExtra = trpc.participation.registerExtra.useMutation({
    onSuccess: result => {
      void utils.participation.report.invalidate();
      void utils.participation.extras.invalidate();
      void utils.gamification.invalidate();
      setExtraOpen(false);
      setExtraServer("");
      setExtraRole("0");
      setExtraReason("");
      if (!result.points.granted && result.points.reason === "ERROR")
        toast.error(
          "Participação salva, mas os pontos falharam. Use Reprocessar pontuação na lista."
        );
      else
        toast.success("Participação extra registrada e pontuação processada.");
    },
    onError: error => toast.error(errorMessage(error)),
  });
  const report = trpc.participation.report.useQuery(
    { celebrationId: Number(selected) || 1 },
    { enabled: !!selected, refetchInterval: 30000 }
  );
  const extras = trpc.participation.extras.useQuery(undefined, {
    refetchInterval: 30000,
  });
  const validate = trpc.participation.validatePresence.useMutation({
    onSuccess: result => {
      void utils.participation.report.invalidate();
      void utils.gamification.balance.invalidate();
      if (
        result.points &&
        !result.points.granted &&
        result.points.reason === "ERROR"
      )
        toast.error(
          "Presença salva, mas a pontuação falhou. Use Reprocessar pontuação para tentar novamente."
        );
      else toast.success("Presença validada e pontuação processada.");
    },
    onError: e => toast.error(errorMessage(e)),
  });
  const review = trpc.participation.reviewExtra.useMutation({
    onSuccess: result => {
      void utils.participation.extras.invalidate();
      void utils.participation.report.invalidate();
      void utils.gamification.balance.invalidate();
      setReason("");
      if (
        result.points &&
        !result.points.granted &&
        result.points.reason === "ERROR"
      )
        toast.error(
          "Serviço validado, mas a pontuação falhou. Selecione a celebração e use Reprocessar pontuação."
        );
      else toast.success("Solicitação analisada.");
    },
    onError: e => toast.error(errorMessage(e)),
  });
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Participações e check-in</h1>
        <p className="text-sm text-muted-foreground">
          Acompanhe confirmação, chegada, substituições e serviços fora da
          escala. Horários registrados pelo servidor do sistema.
        </p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Confirmações e chegadas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Label htmlFor="participation-celebration">Celebração</Label>
          <select
            id="participation-celebration"
            className="w-full rounded border bg-background p-2"
            value={selected}
            onChange={e => setSelected(e.target.value)}
          >
            <option value="">Selecione uma celebração publicada</option>
            {celebrations.data?.map(c => (
              <option key={c.id} value={c.id}>
                {formatDate(c.date)} · {formatTime(c.startTime)} · {c.title}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            A validação libera 15 minutos antes do início. Check-in não é
            obrigatório para a conferência da coordenação.
          </p>
          <Button
            variant="outline"
            disabled={!selected}
            onClick={() => setExtraOpen(true)}
          >
            Registrar servidor fora da escala
          </Button>
          {(celebrations.isError || report.isError) && (
            <p role="alert">Não foi possível carregar os registros.</p>
          )}
          {report.isLoading && selected && <p>Carregando…</p>}
          {report.data?.map(row => (
            <div
              key={row.assignmentId}
              className="space-y-2 rounded-lg border p-4"
            >
              <p className="font-medium">
                {row.serverName} · {row.roleName}
              </p>
              <p className="text-sm">
                Confirmação:{" "}
                {row.status === "CONFIRMED"
                  ? "confirmada"
                  : row.status === "DECLINED"
                    ? "não poderá participar"
                    : "Aguardando confirmação"}
                {row.respondedAt
                  ? ` · ${formatDateTime(row.respondedAt, row.timeZone)} · ${row.early ? "com antecedência" : "após o prazo"}`
                  : ""}
              </p>
              <p className="text-sm">
                Check-in:{" "}
                {row.checkedInAt
                  ? `${formatDateTime(row.checkedInAt, row.timeZone)} · ${row.checkinEarly ? "antes do início" : "após o início"}`
                  : "ainda não realizado"}
              </p>
              <p className="text-sm">
                Presença:{" "}
                {row.attendanceStatus === "PRESENT"
                  ? "validada pela coordenação"
                  : "a conferir"}
              </p>
              <Button
                size="sm"
                disabled={
                  validate.isPending ||
                  !attendanceValidationOpen(row.start, now) ||
                  row.status === "DECLINED"
                }
                onClick={() =>
                  validate.mutate({ assignmentId: row.assignmentId })
                }
              >
                {row.attendanceStatus === "PRESENT"
                  ? "Reprocessar pontuação"
                  : "Validar presença e contabilizar pontos"}
              </Button>
            </div>
          ))}
          {selected && report.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nenhum servidor ativo nesta escala.
            </p>
          )}
        </CardContent>
      </Card>
      {isManager && <SubstitutionBoard />}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Participações extras aguardando validação
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Confirme que o servidor realmente serviu. O sistema não concede
            pontos apenas pelo pedido.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <Label htmlFor="extra-review-reason">Observação da análise</Label>
          <Input
            id="extra-review-reason"
            maxLength={500}
            placeholder="Ex.: serviço conferido durante a celebração"
            value={reason}
            onChange={e => setReason(e.target.value)}
          />
          {extras.isLoading ? (
            <p>Carregando solicitações…</p>
          ) : extras.isError ? (
            <p role="alert">Não foi possível carregar as solicitações.</p>
          ) : !extras.data?.length ? (
            <p className="text-sm text-muted-foreground">
              Nenhum pedido pendente.
            </p>
          ) : (
            extras.data.map(row => (
              <div key={row.id} className="space-y-2 rounded border p-4">
                <p className="font-medium">{row.serverName}</p>
                <p className="text-sm">
                  {formatDate(row.date)} · {row.title}
                </p>
                <div className="flex gap-2">
                  <Button
                    disabled={review.isPending || reason.trim().length < 3}
                    onClick={() =>
                      review.mutate({
                        requestId: row.id,
                        approve: true,
                        reason,
                      })
                    }
                  >
                    Confirmar serviço e conceder pontos
                  </Button>
                  <Button
                    variant="outline"
                    disabled={review.isPending || reason.trim().length < 3}
                    onClick={() =>
                      review.mutate({
                        requestId: row.id,
                        approve: false,
                        reason,
                      })
                    }
                  >
                    Recusar registro
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
      <Dialog
        open={extraOpen}
        onOpenChange={open => {
          if (!registerExtra.isPending) setExtraOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar servidor fora da escala</DialogTitle>
            <DialogDescription>
              {celebrations.data?.find(c => String(c.id) === selected)?.title}.
              Confirme que o servidor compareceu para servir. A ação registra a
              presença e processa os pontos uma única vez.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Label htmlFor="direct-extra-server">Servidor</Label>
            <select
              id="direct-extra-server"
              className="w-full rounded border bg-background p-2"
              value={extraServer}
              onChange={event => setExtraServer(event.target.value)}
            >
              <option value="">Selecione um servidor ativo</option>
              {options.data?.servers.map(server => (
                <option key={server.id} value={server.id}>
                  {server.name}
                </option>
              ))}
            </select>
            <Label htmlFor="direct-extra-role">Função</Label>
            <select
              id="direct-extra-role"
              className="w-full rounded border bg-background p-2"
              value={extraRole}
              onChange={event => setExtraRole(event.target.value)}
            >
              <option value="0">Não definida</option>
              {options.data?.roles.map(role => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            <Label htmlFor="direct-extra-reason">
              Observação da conferência
            </Label>
            <Input
              id="direct-extra-reason"
              maxLength={500}
              value={extraReason}
              onChange={event => setExtraReason(event.target.value)}
              placeholder="Informe como a participação foi conferida"
            />
            {options.isLoading && <p>Carregando servidores e funções…</p>}
            {options.isError && (
              <p role="alert">Não foi possível carregar as opções.</p>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={registerExtra.isPending}
              onClick={() => setExtraOpen(false)}
            >
              Voltar
            </Button>
            <Button
              disabled={
                registerExtra.isPending ||
                !selected ||
                !extraServer ||
                extraReason.trim().length < 3 ||
                !options.data
              }
              onClick={() =>
                registerExtra.mutate({
                  celebrationId: Number(selected),
                  serverId: Number(extraServer),
                  parishRoleId: Number(extraRole),
                  reason: extraReason.trim(),
                })
              }
            >
              {registerExtra.isPending
                ? "Registrando…"
                : "Confirmar presença e contabilizar pontos"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

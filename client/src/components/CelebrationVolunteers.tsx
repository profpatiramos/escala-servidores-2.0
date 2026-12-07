import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSession } from "@/contexts/SessionContext";
import { errorMessage, formatDate, formatTime } from "@/lib/format";
import { toast } from "sonner";

export default function CelebrationVolunteers() {
  const opportunities = trpc.celebrationVolunteers.opportunities.useQuery(
    undefined,
    { refetchInterval: 30000 }
  );
  const utils = trpc.useUtils();
  const apply = trpc.celebrationVolunteers.request.useMutation({
    onSuccess: () => {
      void utils.celebrationVolunteers.invalidate();
      toast.success("Candidatura enviada! Aguarde a aprovação da coordenação.");
    },
    onError: e => toast.error(errorMessage(e)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>💛 Quero servir em uma missa extra</CardTitle>
        <p className="text-sm text-muted-foreground">
          Ofereça sua disponibilidade nas celebrações abertas. Você só entra na
          escala após aprovação da coordenação. Os pontos dependem da presença
          validada.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {opportunities.isLoading ? (
          <p>Carregando celebrações…</p>
        ) : opportunities.isError ? (
          <p role="alert">
            Não foi possível carregar as celebrações. Tente novamente.
          </p>
        ) : !opportunities.data?.length ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma celebração com candidaturas abertas no momento.
          </p>
        ) : (
          opportunities.data.map(event => (
            <div key={event.id} className="space-y-2 rounded-lg border p-4">
              <p className="font-medium">{event.title}</p>
              <p className="text-sm">
                {formatDate(event.date)} · {formatTime(event.time)}
                {event.location ? ` · ${event.location}` : ""}
              </p>
              {event.requestStatus ? (
                <p className="text-sm font-medium">
                  {event.requestStatus === "PENDING"
                    ? "⏳ Candidatura aguardando aprovação"
                    : event.requestStatus === "APPROVED"
                      ? event.scheduleStatus === "PUBLISHED"
                        ? "✅ Candidatura aprovada — confira Minha escala"
                        : "✅ Candidatura aprovada — aguardando publicação da escala"
                      : "Candidatura analisada: não aprovada. Fale com a coordenação se precisar."}
                </p>
              ) : (
                <Button
                  disabled={apply.isPending}
                  onClick={() => apply.mutate({ celebrationId: event.id })}
                >
                  Quero me candidatar
                </Button>
              )}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function CandidateReview({
  candidate,
  roles,
}: {
  candidate: {
    id: number;
    serverName: string;
    title: string;
    date: string;
    time: string;
  };
  roles: { id: number; name: string }[];
}) {
  const [role, setRole] = useState("0");
  const [reason, setReason] = useState("");
  const utils = trpc.useUtils();
  const review = trpc.celebrationVolunteers.review.useMutation({
    onSuccess: () => {
      void utils.celebrationVolunteers.invalidate();
      void utils.schedules.invalidate();
      void utils.monthlySchedule.invalidate();
      toast.success(
        "Candidatura analisada. A aprovação inclui o servidor na escala, sem registrar presença nem pontos."
      );
    },
    onError: e => toast.error(errorMessage(e)),
  });
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <p className="font-medium">{candidate.serverName}</p>
      <p className="text-sm">
        {candidate.title} · {formatDate(candidate.date)} ·{" "}
        {formatTime(candidate.time)}
      </p>
      <Label htmlFor={`volunteer-role-${candidate.id}`}>Função na escala</Label>
      <select
        id={`volunteer-role-${candidate.id}`}
        className="w-full rounded border bg-background p-2"
        value={role}
        onChange={e => setRole(e.target.value)}
      >
        <option value="0">Não definida</option>
        {roles
          .filter(r => r.name !== "Não definida")
          .map(r => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
      </select>
      <Label htmlFor={`volunteer-reason-${candidate.id}`}>
        Observação da análise (obrigatória)
      </Label>
      <Input
        id={`volunteer-reason-${candidate.id}`}
        maxLength={350}
        value={reason}
        onChange={e => setReason(e.target.value)}
        placeholder="Ex.: disponibilidade conferida com a família"
        aria-describedby={`volunteer-help-${candidate.id}`}
      />
      <p
        id={`volunteer-help-${candidate.id}`}
        className="text-xs text-muted-foreground"
      >
        Escreva pelo menos 3 caracteres para liberar os botões. Aprovar inclui o
        servidor. Se a escala já estiver publicada, os participantes serão
        avisados; se estiver em rascunho, aguarde a publicação oficial.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          disabled={review.isPending || reason.trim().length < 3}
          onClick={() =>
            review.mutate({
              requestId: candidate.id,
              approve: true,
              parishRoleId: Number(role),
              reason,
            })
          }
        >
          Aprovar e incluir na escala
        </Button>
        <Button
          variant="outline"
          disabled={review.isPending || reason.trim().length < 3}
          onClick={() =>
            review.mutate({ requestId: candidate.id, approve: false, reason })
          }
        >
          Não aprovar
        </Button>
      </div>
    </div>
  );
}

export function VolunteerManagement({
  celebrationId,
  canOpen = false,
}: {
  celebrationId?: number;
  canOpen?: boolean;
}) {
  const { isManager } = useSession();
  const utils = trpc.useUtils();
  const settings = trpc.celebrationVolunteers.settings.useQuery(
    { celebrationId: celebrationId ?? 0 },
    { enabled: isManager && !!celebrationId }
  );
  const pending = trpc.celebrationVolunteers.pending.useQuery(
    celebrationId ? { celebrationId } : undefined,
    { enabled: isManager, refetchInterval: 30000 }
  );
  const roles = trpc.availability.roles.list.useQuery(
    { includeInactive: false },
    { enabled: isManager }
  );
  const setOpen = trpc.celebrationVolunteers.setOpen.useMutation({
    onSuccess: (_, input) => {
      void utils.celebrationVolunteers.invalidate();
      toast.success(
        input.open
          ? "Candidaturas abertas no perfil dos servidores."
          : "Novas candidaturas encerradas. Você ainda pode analisar os pedidos recebidos."
      );
    },
    onError: e => toast.error(errorMessage(e)),
  });
  if (!isManager) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Candidaturas para missas extras</CardTitle>
        <p className="text-sm text-muted-foreground">
          Os servidores se oferecem e a coordenação aprova a inclusão na escala.
          Isso não valida presença nem concede pontos.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {celebrationId && (
          <div className="space-y-2">
            <p className="font-medium">
              {settings.data?.open
                ? "Inscrições abertas"
                : "Inscrições fechadas"}
            </p>
            <Button
              variant="outline"
              disabled={
                settings.isLoading ||
                settings.isError ||
                setOpen.isPending ||
                (!settings.data?.open && !canOpen)
              }
              onClick={() =>
                setOpen.mutate({ celebrationId, open: !settings.data?.open })
              }
            >
              {settings.data?.open
                ? "Encerrar candidaturas"
                : "Abrir candidaturas para esta celebração"}
            </Button>
            {!canOpen && !settings.data?.open && (
              <p className="text-xs text-muted-foreground">
                Cadastre uma escala ativa para uma celebração futura antes de
                abrir as candidaturas.
              </p>
            )}
          </div>
        )}
        {(settings.isError || roles.isError || pending.isError) && (
          <p role="alert">
            Não foi possível carregar os dados. Atualize a página antes de
            continuar.
          </p>
        )}
        {pending.isLoading ? (
          <p>Carregando candidaturas…</p>
        ) : !pending.isError && !pending.data?.length ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma candidatura aguardando análise.
          </p>
        ) : (
          pending.data?.map(candidate => (
            <CandidateReview
              key={candidate.id}
              candidate={candidate}
              roles={roles.data ?? []}
            />
          ))
        )}
      </CardContent>
    </Card>
  );
}

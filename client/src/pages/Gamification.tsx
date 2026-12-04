/**
 * Gamificação: saldo, conquistas e ranking.
 *
 * Dois padrões da especificação são visíveis aqui de propósito: o ranking pode
 * estar desligado (e vem desligado por padrão), e menores são excluídos do
 * ranking a menos que a paróquia habilite explicitamente. A tela explica isso
 * em vez de simplesmente mostrar uma lista vazia.
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MANUAL_ACHIEVEMENTS } from "@shared/achievementRules";
import { DEFAULT_ACHIEVEMENTS } from "@shared/domain";
import { errorMessage } from "@/lib/format";
import { Award, Info, Medal, Sparkles } from "lucide-react";
import {
  RecognitionJourney,
  RecognitionPodium,
} from "@/components/RecognitionJourney";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/contexts/SessionContext";
import { formatDateTime } from "@/lib/format";
import { trpc } from "@/lib/trpc";
import { POINT_EVENT_LABELS } from "@shared/domain";

export default function Gamification() {
  const { session, isManager } = useSession();
  const [selectedServerId, setSelectedServerId] = useState<number | null>(
    session?.serverId ?? null
  );

  const dependents = trpc.people.myDependents.useQuery(undefined, {
    enabled: session?.role === "RESPONSIBLE",
  });
  const servers = trpc.people.servers.list.useQuery(
    { includeInactive: false },
    { enabled: isManager }
  );

  const options = useMemo(() => {
    if (session?.role === "SERVER") {
      return session.serverId
        ? [{ id: session.serverId, name: session.displayName }]
        : [];
    }
    if (session?.role === "RESPONSIBLE") {
      return (dependents.data ?? []).map(dep => ({
        id: dep.id,
        name: dep.name,
      }));
    }
    return (servers.data ?? []).map(server => ({
      id: server.id,
      name: server.name,
    }));
  }, [session, dependents.data, servers.data]);

  const effectiveServerId = selectedServerId ?? options[0]?.id ?? null;

  const balance = trpc.gamification.balance.useQuery(
    { serverId: effectiveServerId ?? 0 },
    { enabled: effectiveServerId !== null }
  );
  const ranking = trpc.gamification.ranking.useQuery({ limit: 20 });
  const rules = trpc.gamification.rules.forParticipants.useQuery();
  const utils = trpc.useUtils();
  const catalog = trpc.gamification.achievements.catalog.useQuery();
  const [achievementId, setAchievementId] = useState("");
  const [reason, setReason] = useState("");
  const refresh = () => {
    void utils.gamification.achievements.catalog.invalidate();
    void utils.gamification.balance.invalidate();
  };
  const install = trpc.gamification.achievements.installApproved.useMutation({
    onSuccess: () => {
      refresh();
      toast.success(
        "As sete conquistas foram ativadas. O histórico anterior foi preservado."
      );
    },
    onError: e => toast.error(errorMessage(e)),
  });
  const grant = trpc.gamification.achievements.grant.useMutation({
    onSuccess: () => {
      refresh();
      setReason("");
      setAchievementId("");
      toast.success("Conquista concedida.");
    },
    onError: e => toast.error(errorMessage(e)),
  });
  const updateJoined = trpc.people.servers.update.useMutation({
    onSuccess: () => {
      void utils.people.servers.list.invalidate();
      void utils.gamification.balance.invalidate();
      toast.success("Data de ingresso atualizada.");
    },
    onError: error => toast.error(errorMessage(error)),
  });
  const needsCatalog = DEFAULT_ACHIEVEMENTS.some(
    definition => !catalog.data?.some(a => a.name === definition.name)
  );

  return (
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-violet-700 via-indigo-700 to-blue-600 p-6 text-white shadow-sm sm:p-8">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
          <Sparkles className="h-4 w-4" aria-hidden="true" /> Um gesto de cada
          vez
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Reconhecimento
        </h1>
        <p className="mt-2 max-w-xl text-sm text-indigo-100">
          Servir, crescer e celebrar juntos. Acompanhe seus pontos e descubra as
          conquistas da sua caminhada.
        </p>
      </header>

      <Tabs defaultValue="balance">
        <TabsList className="h-auto w-full justify-start gap-1 rounded-2xl bg-violet-100/70 p-1.5 dark:bg-violet-950/50">
          <TabsTrigger className="rounded-xl px-4 py-2.5" value="balance">
            Minha caminhada
          </TabsTrigger>
          <TabsTrigger className="rounded-xl px-4 py-2.5" value="ranking">
            Pódio e ranking
          </TabsTrigger>
        </TabsList>

        <TabsContent value="balance" className="space-y-4 pt-4">
          {options.length > 1 && (
            <Card>
              <CardContent className="p-5">
                <Select
                  value={
                    effectiveServerId ? String(effectiveServerId) : undefined
                  }
                  onValueChange={value => setSelectedServerId(Number(value))}
                >
                  <SelectTrigger className="max-w-xs">
                    <SelectValue placeholder="Selecione o servidor" />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map(option => (
                      <SelectItem key={option.id} value={String(option.id)}>
                        {option.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>
          )}

          {balance.isError ? (
            <Alert variant="destructive">
              <AlertDescription>
                Não foi possível carregar os pontos.{" "}
                <Button
                  variant="outline"
                  onClick={() => void balance.refetch()}
                >
                  Tentar novamente
                </Button>
              </AlertDescription>
            </Alert>
          ) : balance.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : !balance.data ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                Selecione um servidor para ver o saldo de pontos.
              </CardContent>
            </Card>
          ) : !balance.data.enabled ? (
            <Alert>
              <Info className="h-4 w-4" />
              <AlertDescription>
                A gamificação está desativada nesta paróquia. A coordenação pode
                ativá-la nas configurações.
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <RecognitionJourney
                points={balance.data.balance ?? 0}
                name={
                  options.find(option => option.id === effectiveServerId)?.name
                }
                achievements={balance.data.achievements ?? []}
              />

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">
                    Histórico de pontos
                  </CardTitle>
                  <CardDescription>
                    O saldo é sempre a soma das transações — nada é editado
                    diretamente.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {(balance.data.history ?? []).length === 0 ? (
                    <p className="px-6 pb-6 text-sm text-muted-foreground">
                      Nenhuma pontuação registrada ainda.
                    </p>
                  ) : (
                    <div className="divide-y">
                      {(balance.data.history ?? []).map(tx => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between gap-3 px-6 py-3.5"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium">
                              {tx.reason ??
                                POINT_EVENT_LABELS[tx.eventType] ??
                                tx.eventType}
                              {tx.isReversal ? " (estorno)" : ""}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {formatDateTime(tx.createdAt)}
                            </p>
                          </div>
                          <span
                            className={
                              (tx.pointsDelta ?? 0) >= 0
                                ? "shrink-0 text-sm font-semibold tabular-nums text-emerald-600"
                                : "shrink-0 text-sm font-semibold tabular-nums text-destructive"
                            }
                          >
                            {(tx.pointsDelta ?? 0) >= 0 ? "+" : ""}
                            {tx.pointsDelta}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        <TabsContent value="ranking" className="space-y-4 pt-4">
          {ranking.isError ? (
            <Alert variant="destructive">
              <AlertDescription>
                Não foi possível carregar o ranking.{" "}
                <Button
                  variant="outline"
                  onClick={() => void ranking.refetch()}
                >
                  Tentar novamente
                </Button>
              </AlertDescription>
            </Alert>
          ) : ranking.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : !ranking.data?.enabled ? (
            <Alert>
              <Info className="h-4 w-4" />
              <AlertDescription>
                O ranking está desativado nesta paróquia. Essa é a configuração
                padrão: a comparação pública entre servidores só existe se a
                coordenação decidir habilitá-la.
              </AlertDescription>
            </Alert>
          ) : (ranking.data.entries ?? []).length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
                <Medal className="h-8 w-8 text-muted-foreground" />
                <p className="font-medium">Ranking sem participantes</p>
                <p className="max-w-sm text-sm text-muted-foreground">
                  Servidores menores de idade só entram no ranking se a paróquia
                  habilitar essa opção explicitamente.
                </p>
              </CardContent>
            </Card>
          ) : (
            <RecognitionPodium
              entries={ranking.data.entries ?? []}
              selectedServerId={effectiveServerId}
            />
          )}
        </TabsContent>
      </Tabs>
      <Card>
        <CardHeader>
          <CardTitle>Conquistas da pastoral</CardTitle>
          <CardDescription>
            Marcos acumulados, sem exigir sequências perfeitas. Cada conquista é
            concedida uma única vez e não acrescenta pontos extras.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {catalog.isError ? (
            <p role="alert">
              Não foi possível carregar as conquistas.{" "}
              <Button variant="outline" onClick={() => void catalog.refetch()}>
                Tentar novamente
              </Button>
            </p>
          ) : catalog.isLoading ? (
            <Skeleton className="h-24" />
          ) : (
            <>
              {isManager && needsCatalog && (
                <div className="space-y-2 rounded border p-3">
                  <p className="text-sm">
                    Atualize o catálogo para as sete conquistas aprovadas. As
                    antigas serão arquivadas e os reconhecimentos já concedidos
                    serão mantidos.
                  </p>
                  <Button
                    disabled={install.isPending}
                    onClick={() => install.mutate()}
                  >
                    {install.isPending
                      ? "Atualizando…"
                      : "Ativar as sete conquistas"}
                  </Button>
                </div>
              )}
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {(catalog.data ?? []).map((a, index) => (
                  <li
                    key={a.id}
                    className={`space-y-2 rounded-2xl border p-4 ${["border-violet-200 bg-violet-50/60 dark:border-violet-800 dark:bg-violet-950/30", "border-emerald-200 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30", "border-amber-200 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30"][index % 3]}`}
                  >
                    <Award
                      className="h-8 w-8 text-violet-600 dark:text-violet-300"
                      aria-hidden="true"
                    />
                    <p className="font-medium">
                      {a.name}{" "}
                      <Badge variant="outline">
                        {MANUAL_ACHIEVEMENTS.includes(a.name) ||
                        (!DEFAULT_ACHIEVEMENTS.some(d => d.name === a.name) &&
                          a.criteriaKind === "MANUAL_ONLY")
                          ? "Confirmada pela coordenação"
                          : "Automática"}
                      </Badge>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {a.description}
                    </p>
                  </li>
                ))}
              </ul>
              {isManager && (
                <div className="space-y-3 rounded border p-4">
                  <h3 className="font-medium">Reconhecer uma contribuição</h3>
                  <Label htmlFor="award-server">Servidor</Label>
                  <select
                    id="award-server"
                    className="w-full rounded border bg-background p-2"
                    value={effectiveServerId ?? ""}
                    onChange={e => setSelectedServerId(Number(e.target.value))}
                  >
                    <option value="" disabled>
                      Selecione o servidor
                    </option>
                    {options.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <Label htmlFor="award-achievement">Conquista</Label>
                  <select
                    id="award-achievement"
                    className="w-full rounded border bg-background p-2"
                    value={achievementId}
                    onChange={e => setAchievementId(e.target.value)}
                  >
                    <option value="">Selecione a conquista</option>
                    {catalog.data
                      ?.filter(
                        a =>
                          MANUAL_ACHIEVEMENTS.includes(a.name) ||
                          (!DEFAULT_ACHIEVEMENTS.some(d => d.name === a.name) &&
                            a.criteriaKind === "MANUAL_ONLY")
                      )
                      .map(a => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                  <Label htmlFor="award-reason">
                    Atividade realizada e motivo do reconhecimento
                  </Label>
                  <Input
                    id="award-reason"
                    value={reason}
                    maxLength={500}
                    onChange={e => setReason(e.target.value)}
                    placeholder="Descreva a contribuição observada"
                  />
                  <Button
                    disabled={
                      grant.isPending ||
                      !effectiveServerId ||
                      !achievementId ||
                      reason.trim().length < 3
                    }
                    onClick={() => {
                      if (effectiveServerId)
                        grant.mutate({
                          serverId: effectiveServerId,
                          achievementId: Number(achievementId),
                          reason: reason.trim(),
                        });
                    }}
                  >
                    {grant.isPending ? "Concedendo…" : "Conceder conquista"}
                  </Button>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                O progresso automático é conferido ao abrir o extrato.
                Comunicação considera a antecedência configurada na paróquia;
                Presença especial exige celebração do tipo Solenidade; Nossa
                caminhada exige a data de ingresso no cadastro do servidor.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {isManager && effectiveServerId && (
        <Card>
          <CardContent className="space-y-3 p-5">
            <h2 className="font-medium">Tempo de pastoral · Nossa caminhada</h2>
            <p className="text-sm text-muted-foreground">
              Informe a data real de ingresso de{" "}
              {options.find(s => s.id === effectiveServerId)?.name}. A conquista
              é concedida após um ano. Não use a data de nascimento.
            </p>
            <form
              key={effectiveServerId}
              className="flex flex-wrap items-end gap-3"
              onSubmit={event => {
                event.preventDefault();
                const value = String(
                  new FormData(event.currentTarget).get("joinedAt") ?? ""
                );
                updateJoined.mutate({
                  id: effectiveServerId,
                  joinedAt: value || null,
                });
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="pastoral-joined">Data de ingresso</Label>
                <Input
                  id="pastoral-joined"
                  name="joinedAt"
                  type="date"
                  defaultValue={
                    servers.data?.find(s => s.id === effectiveServerId)
                      ?.joinedAt ?? ""
                  }
                />
              </div>
              <Button
                variant="outline"
                disabled={updateJoined.isPending}
                type="submit"
              >
                Salvar data de ingresso
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Como funciona a pontuação</CardTitle>
          <CardDescription>
            Regras da sua paróquia. Regras desativadas não alteram seu saldo. O
            ranking pode estar desligado mesmo com pontuação ativa.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {rules.isLoading ? (
            <Skeleton className="h-20" />
          ) : rules.error ? (
            <p role="alert">
              Não foi possível carregar as regras. Tente novamente.
            </p>
          ) : (
            <ul className="divide-y">
              {(rules.data ?? []).map(rule => (
                <li
                  key={rule.eventType}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {POINT_EVENT_LABELS[rule.eventType]}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {rule.description}
                    </p>
                  </div>
                  <Badge variant={rule.effective ? "default" : "secondary"}>
                    {rule.effective
                      ? `${rule.points > 0 ? "+" : ""}${rule.points} pontos`
                      : "Desativada"}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

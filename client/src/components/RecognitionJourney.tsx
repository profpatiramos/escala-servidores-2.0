import {
  Award,
  Check,
  Crown,
  Heart,
  Sparkles,
  Sprout,
  Star,
  Trophy,
} from "lucide-react";
import {
  recognitionProgress,
  recognitionRanking,
} from "@shared/recognitionProgress";

const medals = [
  {
    Icon: Heart,
    colors:
      "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200",
  },
  {
    Icon: Star,
    colors:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  },
  {
    Icon: Sprout,
    colors:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  },
  {
    Icon: Award,
    colors:
      "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200",
  },
];

export function RecognitionJourney({
  points,
  name,
  achievements,
}: {
  points: number;
  name?: string;
  achievements: { id: number; name: string; description: string | null }[];
}) {
  const journey = recognitionProgress(points);
  return (
    <div className="space-y-5">
      <section
        className="relative overflow-hidden rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-lime-100 p-5 text-emerald-950 dark:border-emerald-800 dark:from-emerald-950 dark:via-slate-950 dark:to-emerald-900 dark:text-emerald-50 sm:p-8"
        aria-label="Progresso pessoal"
      >
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100">
              <Sprout className="h-4 w-4" aria-hidden="true" /> Nível{" "}
              {journey.level} · Sua caminhada
            </span>
            <h2 className="mt-4 break-words text-2xl font-bold tracking-tight sm:text-3xl">
              Cada gesto de serviço conta.
            </h2>
            <p className="mt-2 break-words text-sm text-emerald-800 dark:text-emerald-200">
              {name
                ? `${name}, celebre sua participação na pastoral.`
                : "Celebre sua participação na pastoral."}
            </p>
          </div>
          <div
            className="flex h-24 w-24 shrink-0 rotate-6 items-center justify-center rounded-3xl border-b-4 border-amber-400 bg-amber-100 text-amber-700 shadow-sm sm:h-28 sm:w-28"
            aria-hidden="true"
          >
            <Trophy className="h-14 w-14 -rotate-6" strokeWidth={1.6} />
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white/80 p-4 dark:bg-slate-950/60">
            <p className="text-3xl font-black tabular-nums">
              {points.toLocaleString("pt-BR")}
            </p>
            <p className="mt-1 text-xs font-medium">pontos acumulados</p>
          </div>
          <div className="rounded-2xl bg-white/80 p-4 dark:bg-slate-950/60">
            <p className="text-3xl font-black tabular-nums">
              {achievements.length}
            </p>
            <p className="mt-1 text-xs font-medium">
              {achievements.length === 1
                ? "conquista recebida"
                : "conquistas recebidas"}
            </p>
          </div>
        </div>
        <div className="mt-6">
          <div className="mb-2 flex flex-wrap justify-between gap-2 text-sm font-semibold">
            <span>Rumo ao nível {journey.level + 1}</span>
            <span>Faltam {journey.remaining} pontos</span>
          </div>
          <div
            role="progressbar"
            aria-label={`Progresso para o nível ${journey.level + 1}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={journey.progress}
            aria-valuetext={`${journey.progress} de 100 pontos nesta etapa`}
            className="h-4 overflow-hidden rounded-full bg-emerald-900/10 dark:bg-white/10"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-lime-400"
              style={{ width: `${journey.progress}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-emerald-800 dark:text-emerald-200">
            Um nível a cada 100 pontos. Os níveis mostram seu progresso e não
            concedem pontos extras.
          </p>
        </div>
      </section>
      <section
        className="rounded-3xl border bg-card p-5 sm:p-6"
        aria-labelledby="journey-medals"
      >
        <div className="mb-4 flex items-center gap-3">
          <span className="rounded-xl bg-violet-100 p-2 text-violet-700 dark:bg-violet-950 dark:text-violet-200">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 id="journey-medals" className="font-bold">
              Sua coleção de conquistas
            </h2>
            <p className="text-sm text-muted-foreground">
              Histórias de dedicação, ajuda e presença.
            </p>
          </div>
        </div>
        {achievements.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {achievements.map((achievement, index) => {
              const { Icon, colors } = medals[index % medals.length];
              return (
                <li
                  key={achievement.id}
                  className={`flex items-start gap-3 rounded-2xl border p-4 ${colors}`}
                >
                  <span className="rounded-full bg-white/60 p-2 dark:bg-black/20">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <span className="flex items-center gap-1 text-xs font-semibold">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      Conquistada
                    </span>
                    <h3 className="mt-1 font-bold">{achievement.name}</h3>
                    <p className="mt-1 text-sm">{achievement.description}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="rounded-2xl border border-dashed border-violet-200 bg-violet-50/50 p-6 text-center dark:border-violet-800 dark:bg-violet-950/30">
            <Award
              className="mx-auto mb-3 h-10 w-10 text-violet-500"
              aria-hidden="true"
            />
            <p className="font-semibold">
              Sua primeira conquista começa com a participação.
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Conheça os marcos da pastoral abaixo e siga no seu ritmo.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

type RankingEntry = { serverId: number; name: string; points: number };
export function RecognitionPodium({
  entries,
  selectedServerId,
}: {
  entries: RankingEntry[];
  selectedServerId: number | null;
}) {
  const ranked = recognitionRanking(entries);
  // Keep every tied participant at the same position, including on the podium.
  const top = ranked.filter(entry => entry.position <= 3);
  const positions = [2, 1, 3];
  const palette: Record<number, string> = {
    1: "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100",
    2: "border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100",
    3: "border-orange-200 bg-orange-50 text-orange-950 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-100",
  };
  return (
    <section className="space-y-5" aria-labelledby="podium-title">
      <div className="rounded-3xl border bg-gradient-to-br from-violet-50 via-white to-sky-50 p-4 dark:from-violet-950 dark:via-slate-950 dark:to-sky-950 sm:p-7">
        <div className="text-center">
          <span className="inline-flex rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-800 dark:bg-violet-900 dark:text-violet-100">
            Juntos no serviço
          </span>
          <h2 id="podium-title" className="mt-3 text-2xl font-bold">
            Pódio da pastoral
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Celebramos a dedicação. Cada pessoa faz parte desta caminhada.
          </p>
        </div>
        <div className="mt-7 flex items-end justify-center gap-2 sm:gap-4">
          {positions.map(position => (
            <div
              key={position}
              className={`min-w-0 flex-1 rounded-t-3xl rounded-b-xl border-2 p-2 text-center sm:p-4 ${palette[position]} ${position === 1 ? "pb-10 pt-6 sm:pb-12" : position === 2 ? "pb-6 pt-5" : "pb-3 pt-4"}`}
            >
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-white/70 shadow-sm dark:bg-black/20 sm:h-14 sm:w-14">
                {position === 1 ? (
                  <Crown
                    className="h-7 w-7 text-amber-600"
                    aria-hidden="true"
                  />
                ) : (
                  <Trophy className="h-6 w-6" aria-hidden="true" />
                )}
              </div>
              <p className="text-2xl font-black">{position}º</p>
              {!top.some(entry => entry.position === position) && (
                <p className="mt-2 break-words text-xs font-medium">
                  {ranked.length >= position
                    ? "Posição não ocupada por empate"
                    : "Aguardando participante"}
                </p>
              )}
              {top
                .filter(entry => entry.position === position)
                .map(entry => (
                  <div key={entry.serverId} className="mt-2">
                    <p className="break-words text-xs font-bold sm:text-sm">
                      {entry.name}
                      {entry.serverId === selectedServerId
                        ? " · selecionado"
                        : ""}
                    </p>
                    <p className="mt-1 text-xs font-semibold tabular-nums">
                      {entry.points.toLocaleString("pt-BR")} pts
                    </p>
                  </div>
                ))}
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Pontos acumulados · Empates compartilham a mesma posição.
        </p>
      </div>
      <ol
        className="divide-y overflow-hidden rounded-2xl border bg-card"
        aria-label="Classificação da pastoral"
      >
        {ranked.map(entry => (
          <li
            key={entry.serverId}
            className={`flex items-center gap-3 px-4 py-4 sm:px-6 ${entry.serverId === selectedServerId ? "bg-violet-50 dark:bg-violet-950/40" : ""}`}
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${entry.position <= 3 ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100" : "bg-muted text-muted-foreground"}`}
            >
              {entry.position}º
            </span>
            <span className="min-w-0 flex-1 break-words text-sm font-semibold">
              {entry.name}
              {entry.serverId === selectedServerId && (
                <span className="ml-2 text-xs text-violet-700 dark:text-violet-300">
                  Selecionado
                </span>
              )}
            </span>
            <span className="shrink-0 rounded-full bg-emerald-50 px-3 py-1 text-sm font-bold tabular-nums text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
              {entry.points.toLocaleString("pt-BR")}{" "}
              <span className="text-xs font-medium">pts</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

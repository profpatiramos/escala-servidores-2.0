import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { trpc } from "@/lib/trpc";
import { formatDate, errorMessage } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { monthlyPrintColors, monthlyTeamName } from "@shared/monthlyTeams";
import { monthlyBounds } from "@shared/monthlyReset";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  monthlyPrintEvents,
  monthlyPrintWeekends,
  monthlyPrintInputSchema,
  type MonthlyPrintScope,
} from "@shared/monthlyPrintLayout";

export default function MonthlySchedulePrint({
  year,
  month,
}: {
  year: number;
  month: number;
}) {
  const [open, setOpen] = useState(false);
  const defaults = monthlyBounds(year, month);
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const validRange = monthlyPrintInputSchema.safeParse({
    year,
    month,
    from,
    to,
  });
  const [scope, setScope] = useState<MonthlyPrintScope>("PUBLISHED");
  const scopeName = useId();
  const scopeLabel =
    scope === "PUBLISHED"
      ? "Somente publicadas"
      : "Todas as celebrações salvas";
  const data = trpc.monthlySchedule.printMonth.useQuery(
    { year, month, from, to },
    { enabled: open && validRange.success, staleTime: 0 }
  );
  const label = `${formatDate(from)} a ${formatDate(to)}`;
  const events = monthlyPrintEvents(data.data?.events ?? [], scope);
  const layout = monthlyPrintWeekends(events);
  type Event = NonNullable<typeof data.data>["events"][number];
  const eventContent = (event: Event) => (
    <>
      <h3 className="monthly-event-title">
        {event.color ? monthlyTeamName(event.color, event.group) : event.title}
      </h3>
      <p className="monthly-event-status">
        {event.status === "PUBLISHED"
          ? "Publicada"
          : event.status === "PROPOSED"
            ? "Proposta"
            : event.status === "DRAFT"
              ? "Rascunho"
              : (event.status ?? "Sem escala")}
      </p>
      {event.people.length ? (
        <table className="monthly-members">
          <thead>
            <tr>
              <th>Servidor</th>
              {event.rolesEnabled && <th>Função</th>}
              <th>Observações</th>
            </tr>
          </thead>
          <tbody>
            {event.people.map(person => (
              <tr key={`${person.serverId}:${person.role}`}>
                <td>{person.name}</td>
                {event.rolesEnabled && (
                  <td>{person.role === "Não definida" ? "—" : person.role}</td>
                )}
                <td>
                  {[person.onVacation ? "🌴 Em férias" : null, person.observation]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="monthly-empty">Sem servidores alocados.</p>
      )}
    </>
  );
  const content = () => (
    <>
      {layout.weekends.map((weekend, index) => (
        <section className="monthly-weekend-page" key={weekend.saturday}>
          <header className="monthly-page-header">
            <h1>Servidores do Altar · {label}</h1>
            <p className="monthly-event-status">{scopeLabel}</p>
            <h2>
              Fim de semana {index + 1} · {formatDate(weekend.saturday)} e{" "}
              {formatDate(weekend.sunday)}
            </h2>
          </header>
          <div className="monthly-weekend-grid">
            {weekend.cards.map(card => {
              const palette = monthlyPrintColors[card.slot.printColor];
              return (
                <article
                  key={card.slot.id}
                  className="monthly-weekend-card"
                  style={{
                    borderColor: palette.border,
                    borderLeftWidth: 7,
                    background: palette.background,
                  }}
                >
                  <h2
                    className="monthly-slot-title"
                    style={{ color: palette.ink }}
                  >
                    {card.slot.label}
                  </h2>
                  <p className="monthly-card-date">{formatDate(card.date)}</p>
                  {card.events.length ? (
                    card.events.map(event => (
                      <div key={event.id}>{eventContent(event)}</div>
                    ))
                  ) : (
                    <p className="monthly-empty">
                      {card.date < from || card.date > to
                        ? "Fora do período selecionado."
                        : scope === "PUBLISHED"
                          ? "Nenhuma celebração publicada para este horário no período selecionado."
                          : "Nenhuma celebração salva para este horário no período selecionado."}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ))}
      {layout.extras.length > 0 && (
        <section className="monthly-weekend-page">
          <header className="monthly-page-header">
            <h1>Servidores do Altar · {label}</h1>
            <p className="monthly-event-status">{scopeLabel}</p>
            <h2>Celebrações extras</h2>
          </header>
          {layout.extras.map(event => (
            <article className="monthly-weekend-card" key={event.id}>
              <h2>
                {formatDate(event.date)} · {event.time.slice(0, 5)}
              </h2>
              {eventContent(event)}
            </article>
          ))}
        </section>
      )}
      {!events.length && (
        <p>
          {scope === "PUBLISHED"
            ? "Nenhuma celebração publicada neste período."
            : "Nenhuma celebração salva neste período."}
        </p>
      )}
    </>
  );
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h3 className="font-medium">Imprimir escala por fim de semana</h3>
      <p className="text-sm text-muted-foreground">
        Uma página A4 por fim de semana, com quatro quadros: sábado 19h e
        domingo 8h, 10h e 19h. A coluna Observações indica férias, ausências e
        substituições; Função aparece quando habilitada na equipe. Na janela de
        impressão, habilite gráficos de segundo plano para manter os fundos
        coloridos.
      </p>
      <div className="flex flex-wrap gap-4">
        <div className="space-y-1.5">
          <Label htmlFor={`${scopeName}-from`}>Data inicial</Label>
          <Input
            id={`${scopeName}-from`}
            type="date"
            value={from}
            onChange={event => {
              setFrom(event.target.value);
              setOpen(false);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${scopeName}-to`}>Data final</Label>
          <Input
            id={`${scopeName}-to`}
            type="date"
            value={to}
            onChange={event => {
              setTo(event.target.value);
              setOpen(false);
            }}
          />
        </div>
      </div>
      {!validRange.success && (
        <p role="alert" className="text-sm text-destructive">
          Informe duas datas válidas, com a data final igual ou posterior à
          inicial.
        </p>
      )}
      <fieldset className="space-y-2 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">
          O que deseja imprimir?
        </legend>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="radio"
            name={scopeName}
            checked={scope === "PUBLISHED"}
            onChange={() => {
              setScope("PUBLISHED");
              setOpen(false);
            }}
          />
          Somente publicadas
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="radio"
            name={scopeName}
            checked={scope === "ALL"}
            onChange={() => {
              setScope("ALL");
              setOpen(false);
            }}
          />
          Todas as celebrações salvas
        </label>
        <p className="text-xs text-muted-foreground">
          A opção “Todas” inclui rascunhos e propostas para revisão, com a
          situação indicada em cada quadro. Canceladas não entram na impressão.
        </p>
      </fieldset>
      <Button
        variant="outline"
        disabled={!validRange.success}
        onClick={() => {
          setOpen(true);
          if (open) void data.refetch();
        }}
      >
        Preparar impressão do período
      </Button>
      {open && (
        <>
          {data.isFetching ? (
            <p>Carregando escala salva…</p>
          ) : data.error ? (
            <p role="alert">{errorMessage(data.error)}</p>
          ) : (
            data.data && (
              <>
                <div className="flex gap-2">
                  <Button
                    disabled={!events.length}
                    onClick={() => window.print()}
                  >
                    Imprimir / salvar PDF
                  </Button>
                  <Button variant="outline" onClick={() => setOpen(false)}>
                    Fechar prévia
                  </Button>
                </div>
                <div className="monthly-print-preview overflow-auto rounded border bg-white p-4 text-black">
                  {content()}
                </div>
                {createPortal(
                  <div className="monthly-print-root">{content()}</div>,
                  document.body
                )}
              </>
            )
          )}
        </>
      )}
      <style>{`
      .monthly-print-root{display:none;}
      .monthly-page-header{margin-bottom:14px;}
      .monthly-page-header h1{font-size:20px;font-weight:700;}
      .monthly-page-header h2{font-size:15px;margin-top:4px;font-weight:600;}
      .monthly-weekend-page{margin-bottom:24px;color:#111;}
      .monthly-weekend-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;}
      .monthly-weekend-card{border:1px solid #bbb;border-radius:8px;padding:12px;min-height:270px;break-inside:avoid;}
      .monthly-slot-title{font-size:17px;font-weight:700;}
      .monthly-card-date{font-size:12px;margin-bottom:8px;}
      .monthly-event-title{font-size:14px;font-weight:700;}
      .monthly-event-status{font-size:10px;margin-bottom:6px;}
      .monthly-members{width:100%;border-collapse:collapse;font-size:11px;}
      .monthly-members th,.monthly-members td{text-align:left;vertical-align:top;padding:5px 3px;border-bottom:1px solid #ccc;overflow-wrap:anywhere;}
      .monthly-members th:first-child{width:50%;}
      .monthly-members tr{break-inside:avoid;}
      .monthly-empty{font-size:12px;margin-top:14px;}
      @media print{
        @page{size:A4 portrait;margin:10mm;}
        body>*:not(.monthly-print-root){display:none!important;}
        .monthly-print-root{display:block!important;color:#111;background:white;font-family:Arial,sans-serif;print-color-adjust:exact;-webkit-print-color-adjust:exact;}
        .monthly-print-root>.monthly-weekend-page+.monthly-weekend-page{break-before:page;page-break-before:always;}
        .monthly-weekend-page{margin:0;}
        .monthly-weekend-grid{gap:4mm;grid-template-rows:repeat(2,minmax(110mm,auto));}
        .monthly-weekend-card{padding:3mm;border-radius:2mm;}
        .monthly-members{font-size:10px;}
        .monthly-members th,.monthly-members td{padding:4px 2px;}
      }
    `}</style>
    </div>
  );
}

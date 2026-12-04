import { useState } from "react";
import { createPortal } from "react-dom";
import { trpc } from "@/lib/trpc";
import { formatDate, errorMessage } from "@/lib/format";
import { Button } from "@/components/ui/button";

export default function MonthlySchedulePrint({
  year,
  month,
}: {
  year: number;
  month: number;
}) {
  const [open, setOpen] = useState(false);
  const data = trpc.monthlySchedule.printMonth.useQuery(
    { year, month },
    { enabled: open, staleTime: 0 }
  );
  const label = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(
    "pt-BR",
    { month: "long", year: "numeric", timeZone: "UTC" }
  );
  const content = () => (
    <>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>
        Servidores do Altar · {label}
      </h1>
      <p style={{ marginBottom: 16 }}>
        Escala salva · Equipe verde / Equipe azul
      </p>
      <table
        style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}
      >
        <thead>
          <tr>
            <th>Data e horário</th>
            <th>Equipe / situação</th>
            <th>Servidores</th>
          </tr>
        </thead>
        <tbody>
          {data.data?.events.map(event => {
            const color =
              event.color === "verde"
                ? "#166534"
                : event.color === "azul"
                  ? "#1e40af"
                  : "#525252";
            return (
              <tr
                key={event.id}
                style={{
                  borderLeft: `7px solid ${color}`,
                  background:
                    event.color === "verde"
                      ? "#f0fdf4"
                      : event.color === "azul"
                        ? "#eff6ff"
                        : "#fafafa",
                }}
              >
                <td style={{ width: "22%" }}>
                  <strong>
                    {formatDate(event.date)} · {event.time.slice(0, 5)}
                  </strong>
                  <br />
                  {event.title}
                </td>
                <td style={{ width: "20%" }}>
                  <strong style={{ color }}>
                    {event.color ? `Equipe ${event.color}` : "Sem cor definida"}
                  </strong>
                  <br />
                  {event.status === "PUBLISHED"
                    ? "Publicada"
                    : event.status === "PROPOSED"
                      ? "Proposta"
                      : event.status === "DRAFT"
                        ? "Rascunho"
                        : (event.status ?? "Sem escala")}
                </td>
                <td>
                  {event.people.length
                    ? event.people.map(person => (
                        <div
                          key={`${person.serverId}:${person.role}`}
                          style={{ marginBottom: 3 }}
                        >
                          {person.name}
                          {person.role !== "Não definida"
                            ? ` · ${person.role}`
                            : ""}
                          {person.onVacation && (
                            <strong> — em férias (revisar alocação)</strong>
                          )}
                        </div>
                      ))
                    : "Sem servidores alocados"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!data.data?.events.length && <p>Nenhuma celebração salva neste mês.</p>}
      <h2 style={{ fontSize: 16, fontWeight: 700, marginTop: 20 }}>
        Servidores em férias
      </h2>
      {data.data?.away.length ? (
        <ul>
          {data.data.away.map(person => (
            <li key={person.serverId}>
              {person.name} — <strong>em férias</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nenhum servidor em férias informado neste mês.</p>
      )}
    </>
  );
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h3 className="font-medium">Imprimir escala com cores</h3>
      <p className="text-sm text-muted-foreground">
        Usa as celebrações e alocações já salvas. Verde e azul aparecem em
        faixas, títulos e fundos. Na janela de impressão, habilite gráficos de
        segundo plano para preservar os fundos coloridos.
      </p>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true);
          if (open) void data.refetch();
        }}
      >
        Preparar impressão do mês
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
                  <Button onClick={() => window.print()}>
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
      .monthly-print-root { display:none; }
      .monthly-print-preview td,.monthly-print-preview th,.monthly-print-root td,.monthly-print-root th {padding:8px;text-align:left;vertical-align:top;border-bottom:1px solid #ccc;}
      @media print {
        @page {size:A4 portrait;margin:12mm;}
        body > *:not(.monthly-print-root) {display:none !important;}
        .monthly-print-root {display:block !important;color:#111;background:white;font-family:Arial,sans-serif;print-color-adjust:exact;-webkit-print-color-adjust:exact;}
        .monthly-print-root thead {display:table-header-group;}
        .monthly-print-root tr {break-inside:avoid;}
      }
    `}</style>
    </div>
  );
}

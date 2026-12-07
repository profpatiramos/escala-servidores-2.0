import { describe, expect, it } from "vitest";
import { participationObservation } from "../shared/participationObservation";

describe("observações da participação", () => {
  it("identifica pedido pendente e ausência sem inventar presença ou falta", () => {
    expect(participationObservation({ status: "PENDING" })).toBe(
      "⏳ Aguardando confirmação"
    );
    expect(
      participationObservation({
        status: "PENDING",
        attendanceStatus: "PRESENT",
      })
    ).toBe("✅ Presença validada");
    expect(participationObservation({ status: "CONFIRMED" })).toBe("✅ Confirmado");
    expect(
      participationObservation({
        status: "CONFIRMED",
        hasPendingSubstitution: true,
      })
    ).toBe("🔄 Substituição solicitada");
    for (const attendanceStatus of [
      "COMMUNICATED_ABSENCE",
      "JUSTIFIED_ABSENCE",
      "UNJUSTIFIED_ABSENCE",
    ]) {
      expect(
        participationObservation({ status: "CONFIRMED", attendanceStatus })
      ).toBe("Ausente");
    }
    expect(participationObservation({ status: "DECLINED" })).toBe(
      "Indisponibilidade informada"
    );
    expect(
      participationObservation({
        status: "CONFIRMED",
        attendanceStatus: "PRESENT",
        hasPendingSubstitution: true,
      })
    ).toBe("✅ Presença validada");
  });
  it("identifica original e substituto aprovado, inclusive uma segunda troca", () => {
    expect(participationObservation({ status: "REPLACED" })).toBe(
      "Substituído(a)"
    );
    expect(
      participationObservation({ status: "PENDING", replacesAssignmentId: 12 })
    ).toBe("Substituto(a) · ⏳ Aguardando confirmação");
    expect(
      participationObservation({ status: "REPLACED", replacesAssignmentId: 12 })
    ).toBe("Substituto(a) · Substituído(a)");
    expect(
      participationObservation({
        status: "CANCELLED",
        replacesAssignmentId: 12,
      })
    ).toBe("");
  });
  it("mantém análise pendente distinta de falta ou confirmação", () => {
    expect(
      participationObservation({
        status: "DECLINED",
        attendanceStatus: "PENDING_REVIEW",
        hasPendingSubstitution: true,
      })
    ).toBe("Pendente de análise");
    expect(
      participationObservation({
        status: "REPLACED",
        hasPendingSubstitution: false,
      })
    ).not.toContain("Ausente");
  });
});

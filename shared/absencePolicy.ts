import { z } from "zod";

export const ABSENCE_CRITERIA = {
  JUSTIFIED_ABSENCE: [
    { value: "HEALTH", label: "Saúde do servidor ou cuidado de familiar" },
    { value: "FAMILY_EMERGENCY", label: "Emergência familiar ou falecimento" },
    {
      value: "TRANSPORT",
      label: "Impedimento de transporte ou dependência do responsável",
    },
    {
      value: "MANDATORY_COMMITMENT",
      label: "Compromisso escolar ou profissional obrigatório",
    },
    { value: "TRAVEL", label: "Viagem ou férias informadas / erro de escala" },
  ],
  UNJUSTIFIED_ABSENCE: [
    {
      value: "FORGOTTEN",
      label: "Esquecimento, com divulgação e acesso à escala conferidos",
    },
    {
      value: "NO_EXPLANATION",
      label: "Sem motivo informado após contato da coordenação",
    },
    {
      value: "WITHDRAWAL",
      label: "Desistência sem comunicação e sem impedimento relevante",
    },
    {
      value: "RECURRING",
      label: "Ausências recorrentes sem explicação, após conversa",
    },
  ],
  PENDING_REVIEW: [
    {
      value: "AWAITING_EXPLANATION",
      label: "Aguardando esclarecimento do servidor ou responsável",
    },
  ],
} as const;
export type AbsenceReviewStatus = keyof typeof ABSENCE_CRITERIA;
export const absenceReviewSchema = z
  .object({
    assignmentId: z.number().int().positive(),
    status: z.enum([
      "JUSTIFIED_ABSENCE",
      "UNJUSTIFIED_ABSENCE",
      "PENDING_REVIEW",
    ]),
    criterion: z.string(),
    reason: z.string().trim().min(3).max(350),
  })
  .superRefine((input, ctx) => {
    if (!ABSENCE_CRITERIA[input.status].some(c => c.value === input.criterion))
      ctx.addIssue({
        code: "custom",
        path: ["criterion"],
        message: "Selecione um motivo compatível com a classificação.",
      });
  });
export function absenceCriterionLabel(
  status: AbsenceReviewStatus,
  criterion: string
) {
  return ABSENCE_CRITERIA[status].find(c => c.value === criterion)!.label;
}

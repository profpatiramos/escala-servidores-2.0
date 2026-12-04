import { monthlyTeamName } from "@shared/monthlyTeams";
export default function CelebrationTeamBadge({
  color,
  group,
}: {
  color?: string | null;
  group?: string | null;
}) {
  if (!color) return null;
  return (
    <span
      className={
        color === "amarela"
          ? "rounded-full bg-yellow-100 px-2.5 py-1 text-xs font-medium text-yellow-900 dark:bg-yellow-950 dark:text-yellow-200"
          : color === "laranja"
            ? "rounded-full bg-orange-100 px-2.5 py-1 text-xs font-medium text-orange-900 dark:bg-orange-950 dark:text-orange-200"
            : color === "verde"
              ? "rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              : "rounded-full bg-blue-100 px-2.5 py-1 text-xs font-medium text-blue-900 dark:bg-blue-950 dark:text-blue-200"
      }
    >
      {monthlyTeamName(color, group)}
    </span>
  );
}

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  parishMembers,
  responsibles,
  sessions,
  users,
} from "../drizzle/schema";
import { hashSecret, hashToken } from "./auth/crypto";
const mocks = vi.hoisted(() => ({ db: vi.fn() }));
vi.mock("./db", () => ({ getDbOrThrow: mocks.db }));
import {
  loginWithPassword,
  resolveActorFromToken,
  resolveUserScope,
} from "./auth/service";
describe("login e sessão dos responsáveis", () => {
  let user: any, memberships: any[], responsibleActive: boolean, created: any[];
  beforeEach(async () => {
    created = [];
    responsibleActive = true;
    user = {
      id: 11,
      name: "Responsável fictício",
      email: "responsavel@example.test",
      status: "ACTIVE",
      passwordHash: await hashSecret("SenhaTeste123"),
      failedLoginAttempts: 0,
      lockedUntil: null,
      mustChangePassword: true,
      isPlatformAdmin: false,
    };
    memberships = [
      {
        parishId: 7,
        role: "RESPONSIBLE",
        parishStatus: "ACTIVE",
        settings: { attendanceValidatorUserIds: [] },
      },
    ];
    mocks.db.mockResolvedValue({
      select: () => ({
        from: (table: unknown) => {
          const rows = () =>
            table === users
              ? [user]
              : table === parishMembers
                ? memberships
                : table === responsibles
                  ? responsibleActive
                    ? [{ id: 17 }]
                    : []
                  : table === sessions
                    ? created
                    : [];
          const query: any = {
            innerJoin: () => query,
            where: () =>
              Object.assign(Promise.resolve(rows()), {
                limit: async () => rows(),
              }),
          };
          return query;
        },
      }),
      update: (table: unknown) => ({
        set: (patch: any) => ({
          where: async () => {
            if (table === users) Object.assign(user, patch);
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: async (value: any) => {
          if (table === sessions)
            created.push({ id: 31, ...value, revokedAt: null });
        },
      }),
    });
  });
  it("entra com senha real criptografada, normaliza e-mail e restaura o perfil familiar", async () => {
    const result = await loginWithPassword(
      " RESPONSAVEL@EXAMPLE.TEST ",
      "SenhaTeste123"
    );
    expect(result).toMatchObject({
      role: "RESPONSIBLE",
      parishId: 7,
      mustChangePassword: true,
    });
    expect(created[0].tokenHash).toBe(hashToken(result.token));
    expect(created[0].tokenHash).not.toBe(result.token);
    await expect(resolveActorFromToken(result.token)).resolves.toMatchObject({
      type: "USER",
      role: "RESPONSIBLE",
      responsibleId: 17,
      attendanceValidator: false,
    });
  });
  it("não cria sessão com senha incorreta ou conta bloqueada", async () => {
    await expect(
      loginWithPassword(user.email, "SenhaErrada123")
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(user.failedLoginAttempts).toBe(1);
    expect(created).toEqual([]);
    user.status = "BLOCKED";
    await expect(
      loginWithPassword(user.email, "SenhaTeste123")
    ).rejects.toBeDefined();
    expect(created).toEqual([]);
  });
  it("preserva o perfil de administrador e o vínculo de responsável no mesmo login", async () => {
    memberships.push({
      parishId: 7,
      role: "PARISH_ADMIN",
      parishStatus: "ACTIVE",
      settings: {},
    });
    const result = await loginWithPassword(user.email, "SenhaTeste123");
    expect(result.role).toBe("PARISH_ADMIN");
    await expect(resolveActorFromToken(result.token)).resolves.toMatchObject({
      role: "PARISH_ADMIN",
      responsibleId: 17,
    });
  });
  it("revoga a capacidade de presença na próxima requisição, sem precisar recriar login", async () => {
    memberships[0].settings.attendanceValidatorUserIds = [11];
    const result = await loginWithPassword(user.email, "SenhaTeste123");
    await expect(resolveActorFromToken(result.token)).resolves.toMatchObject({
      role: "RESPONSIBLE",
      attendanceValidator: true,
    });
    memberships[0].settings.attendanceValidatorUserIds = [];
    await expect(resolveActorFromToken(result.token)).resolves.toMatchObject({
      attendanceValidator: false,
    });
  });
  it("não herda concessão de outra paróquia e permite validador sem dependentes", async () => {
    memberships.push({
      parishId: 8,
      role: "RESPONSIBLE",
      parishStatus: "ACTIVE",
      settings: { attendanceValidatorUserIds: [11] },
    });
    await expect(resolveUserScope(11)).resolves.toMatchObject({
      parishId: 7,
      attendanceValidator: false,
    });
    responsibleActive = false;
    memberships[0].settings.attendanceValidatorUserIds = [11];
    await expect(resolveUserScope(11)).resolves.toMatchObject({
      responsibleId: null,
      attendanceValidator: true,
    });
  });
});

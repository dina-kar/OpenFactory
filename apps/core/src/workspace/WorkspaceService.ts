import { randomUUID } from "node:crypto";
import { SlugTaken, type CreateWorkspaceInput, type Workspace } from "@openfactory/contracts";
import { asc, eq, schema } from "@openfactory/db";
import { Context, Effect, Layer } from "effect";
import { Db } from "../db.js";

const SLUG_CONSTRAINT = "workspace_slug_unique";

/** True when `error` (or a cause drizzle wrapped it in) is Postgres' unique violation on slug. */
const isSlugTaken = (error: unknown): boolean => {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const { code, constraint } = e as { code?: string; constraint?: string };
    if (code === "23505") return constraint === SLUG_CONSTRAINT;
  }
  return false;
};

export class WorkspaceService extends Context.Service<
  WorkspaceService,
  {
    /** Workspaces `userId` belongs to, oldest first. */
    readonly list: (userId: string) => Effect.Effect<ReadonlyArray<Workspace>>;
    /** Creates a workspace with `userId` as its owner. */
    readonly create: (
      userId: string,
      input: CreateWorkspaceInput,
    ) => Effect.Effect<Workspace, SlugTaken>;
  }
>()("@openfactory/core/WorkspaceService") {
  static readonly layer: Layer.Layer<WorkspaceService, never, Db> = Layer.effect(
    WorkspaceService,
    Effect.gen(function* () {
      const { db } = yield* Db;
      const { workspace, workspaceMember } = schema;

      const list = (userId: string) =>
        Effect.promise(() =>
          db
            .select({
              id: workspace.id,
              name: workspace.name,
              slug: workspace.slug,
              role: workspaceMember.role,
              createdAt: workspace.createdAt,
            })
            .from(workspaceMember)
            .innerJoin(workspace, eq(workspace.id, workspaceMember.workspaceId))
            .where(eq(workspaceMember.userId, userId))
            .orderBy(asc(workspace.createdAt)),
        ).pipe(Effect.map((rows) => rows.map(toWorkspace)));

      const create = (userId: string, input: CreateWorkspaceInput) =>
        Effect.tryPromise({
          try: () =>
            db.transaction(async (tx) => {
              const [row] = await tx
                .insert(workspace)
                .values({ id: randomUUID(), name: input.name, slug: input.slug })
                .returning();
              await tx
                .insert(workspaceMember)
                .values({ workspaceId: row!.id, userId, role: "owner" });
              return toWorkspace({ ...row!, role: "owner" });
            }),
          catch: (error) => error,
        }).pipe(
          Effect.catchIf(isSlugTaken, () => Effect.fail(new SlugTaken({ slug: input.slug }))),
          Effect.catch((error) =>
            error instanceof SlugTaken ? Effect.fail(error) : Effect.die(error),
          ),
        );

      return WorkspaceService.of({ list, create });
    }),
  );
}

const toWorkspace = (row: {
  id: string;
  name: string;
  slug: string;
  role: string;
  createdAt: Date;
}): Workspace => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  role: row.role as Workspace["role"],
  createdAt: row.createdAt.toISOString(),
});

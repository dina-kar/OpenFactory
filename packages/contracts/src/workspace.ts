import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { SlugTaken } from "./errors.ts";

export const WorkspaceRole = Schema.Literals(["owner", "admin", "member"]);
export type WorkspaceRole = typeof WorkspaceRole.Type;

export const Workspace = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  slug: Schema.String,
  role: WorkspaceRole,
  /** ISO-8601 timestamp. */
  createdAt: Schema.String,
});
export type Workspace = typeof Workspace.Type;

const WorkspaceName = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(64));
const WorkspaceSlug = Schema.String.check(
  Schema.isPattern(/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/),
);

export const CreateWorkspaceInput = Schema.Struct({
  name: WorkspaceName,
  slug: WorkspaceSlug,
});
export type CreateWorkspaceInput = typeof CreateWorkspaceInput.Type;

export const WorkspaceRpcs = RpcGroup.make(
  Rpc.make("workspace.list", { success: Schema.Array(Workspace) }),
  Rpc.make("workspace.create", {
    payload: CreateWorkspaceInput,
    success: Workspace,
    error: SlugTaken,
  }),
);

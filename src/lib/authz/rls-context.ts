import type { Firestore } from "firebase-admin/firestore";
import type { WorkspaceRole } from "@/lib/authz/permissions";
import type { ShareScope } from "@/lib/validation/share";

/**
 * Row-Level Security (RLS) Context bound strictly to a single workspace/site.
 *
 * Ensures every Firestore query and mutation is anchored to ONLY the active
 * `allowedWorkspaceId` (and `allowedItemIds` when scoped to specific items),
 * preventing any cross-tenant crawls, collectionGroup global scans, or access to
 * other users' workspaces/platforms.
 */
export interface WorkspaceRlsContext {
  readonly actorUid: string | null;
  readonly allowedWorkspaceId: string;
  readonly allowedScope: ShareScope;
  readonly allowedItemIds: ReadonlySet<string> | null;
  readonly role: WorkspaceRole;
  readonly isShareContext: boolean;
}

export class RlsViolationError extends Error {
  readonly status = 403;
  readonly code = "RLS_CONTEXT_VIOLATION";

  constructor(message: string) {
    super(message);
    this.name = "RlsViolationError";
  }
}

export function createWorkspaceRlsContext(params: {
  actorUid: string | null;
  workspaceId: string;
  role: WorkspaceRole;
  scope?: ShareScope;
  itemIds?: string[];
  isShareContext?: boolean;
}): WorkspaceRlsContext {
  const cleanWsId = (params.workspaceId || "").trim();
  if (!cleanWsId) {
    throw new RlsViolationError("RLS context requires a non-empty workspaceId");
  }

  const scope: ShareScope = params.scope || "workspace";
  const hasItemRestriction =
    (scope === "item" || scope === "selected_items") && Array.isArray(params.itemIds);

  return Object.freeze({
    actorUid: params.actorUid,
    allowedWorkspaceId: cleanWsId,
    allowedScope: scope,
    allowedItemIds: hasItemRestriction ? new Set(params.itemIds) : null,
    role: params.role,
    isShareContext: Boolean(params.isShareContext),
  });
}

/**
 * Verifies that any query or write target stays strictly inside the active RLS boundary.
 */
export function assertRlsScope(
  ctx: WorkspaceRlsContext,
  targetWorkspaceId: string,
  targetItemId?: string
): void {
  if (targetWorkspaceId !== ctx.allowedWorkspaceId) {
    throw new RlsViolationError(
      `RLS blocked cross-workspace access to '${targetWorkspaceId}' from context '${ctx.allowedWorkspaceId}'`
    );
  }

  if (
    targetItemId &&
    ctx.allowedItemIds !== null &&
    !ctx.allowedItemIds.has(targetItemId)
  ) {
    throw new RlsViolationError(
      `RLS blocked access to item '${targetItemId}' outside allowed share selection`
    );
  }
}

/**
 * Returns a workspace-scoped Firestore document reference validated by RLS context.
 */
export function getRlsWorkspaceRef(adminDb: Firestore, ctx: WorkspaceRlsContext) {
  assertRlsScope(ctx, ctx.allowedWorkspaceId);
  return adminDb.collection("workspaces").doc(ctx.allowedWorkspaceId);
}

/**
 * Returns an items collection reference strictly scoped to the RLS workspace.
 */
export function getRlsItemsCollection(adminDb: Firestore, ctx: WorkspaceRlsContext) {
  return getRlsWorkspaceRef(adminDb, ctx).collection("items");
}

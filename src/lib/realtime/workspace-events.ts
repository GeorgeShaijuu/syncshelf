import crypto from "crypto";
import { getRedisClient, invalidateCache } from "@/lib/redis/client";
import { getAdminDb } from "@/lib/firebase/admin";

export type WorkspaceEventType =
  | "item:created"
  | "item:updated"
  | "item:deleted"
  | "items:batch"
  | "share:updated"
  | "share:revoked";

export interface WorkspaceEventPayload {
  type: WorkspaceEventType;
  itemId?: string;
  itemIds?: string[];
  shareId?: string;
  actorUid?: string;
  timestamp?: number;
}

export interface WorkspaceVersionState {
  version: number;
  lastEventType: WorkspaceEventType;
  updatedAt: number;
}

// In-memory fallback when Redis is not configured
const inMemoryVersions = new Map<string, WorkspaceVersionState>();

// Coalescing buffer for optional outbound webhooks so rapid actions don't fire separate HTTP requests
const webhookCoalesceQueues = new Map<
  string,
  {
    timer: NodeJS.Timeout | null;
    events: WorkspaceEventPayload[];
  }
>();

const EVENT_TTL_SECONDS = 3600; // 1 hour
const WEBHOOK_COALESCE_WINDOW_MS = 600;

/**
 * Publishes an ultra-lightweight workspace mutation marker to Upstash Redis
 * (and local memory fallback) so clients returning from idle/background can check
 * `hasChanged(sinceVersion)` in <5ms with ZERO Firestore reads.
 *
 * Also coalesces rapid consecutive mutations into a single outbound webhook
 * delivery when a workspace has configured a webhook URL.
 */
export async function publishWorkspaceEvent(
  workspaceId: string,
  event: WorkspaceEventPayload
): Promise<number> {
  const version = event.timestamp || Date.now();
  const state: WorkspaceVersionState = {
    version,
    lastEventType: event.type,
    updatedAt: version,
  };

  inMemoryVersions.set(workspaceId, state);

  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.set(`ws_evt:${workspaceId}`, JSON.stringify(state), {
        ex: EVENT_TTL_SECONDS,
      });
    } catch (err) {
      console.warn("[WorkspaceEvents] Redis publish warning:", err);
    }
    invalidateCache(`pub_share_items:${workspaceId}:all`).catch(() => {});
  }

  scheduleCoalescedWebhook(workspaceId, { ...event, timestamp: version });

  return version;
}

/**
 * Reads the latest event version timestamp for a workspace without hitting Firestore.
 */
export async function getWorkspaceEventVersion(
  workspaceId: string
): Promise<WorkspaceVersionState | null> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const raw = await redis.get<string | WorkspaceVersionState>(`ws_evt:${workspaceId}`);
      if (raw) {
        const parsed =
          typeof raw === "string" ? (JSON.parse(raw) as WorkspaceVersionState) : raw;
        return parsed;
      }
    } catch {
      // Fallback to memory
    }
  }

  return inMemoryVersions.get(workspaceId) || null;
}

/**
 * Queues rapid workspace mutations over a 600ms coalescing window
 * before dispatching an outbound webhook, preventing API spikes on bursts.
 */
function scheduleCoalescedWebhook(
  workspaceId: string,
  event: WorkspaceEventPayload
) {
  let queue = webhookCoalesceQueues.get(workspaceId);
  if (!queue) {
    queue = { timer: null, events: [] };
    webhookCoalesceQueues.set(workspaceId, queue);
  }

  queue.events.push(event);

  if (queue.timer) return; // Already scheduled within this coalescing window

  queue.timer = setTimeout(() => {
    const batch = queue!.events.splice(0, queue!.events.length);
    queue!.timer = null;
    webhookCoalesceQueues.delete(workspaceId);

    if (batch.length > 0) {
      dispatchWorkspaceWebhookBatch(workspaceId, batch).catch(() => {});
    }
  }, WEBHOOK_COALESCE_WINDOW_MS);
}

async function dispatchWorkspaceWebhookBatch(
  workspaceId: string,
  events: WorkspaceEventPayload[]
): Promise<void> {
  try {
    const redis = getRedisClient();
    let webhookConfig: { url?: string; secret?: string } | null = null;

    // Check cached webhook config in Redis first to avoid Firestore read on every batch
    if (redis) {
      try {
        const cached = await redis.get<string | { url?: string; secret?: string }>(
          `ws_webhook_cfg:${workspaceId}`
        );
        if (cached !== null && cached !== undefined) {
          webhookConfig = typeof cached === "string" ? JSON.parse(cached) : cached;
        }
      } catch {}
    }

    if (!webhookConfig) {
      const adminDb = getAdminDb();
      const wsDoc = await adminDb.collection("workspaces").doc(workspaceId).get();
      if (!wsDoc.exists) return;
      const settings = wsDoc.data()?.settings || {};
      webhookConfig = {
        url: typeof settings.webhookUrl === "string" ? settings.webhookUrl : "",
        secret: typeof settings.webhookSecret === "string" ? settings.webhookSecret : "",
      };

      if (redis) {
        redis
          .set(`ws_webhook_cfg:${workspaceId}`, JSON.stringify(webhookConfig), { ex: 300 })
          .catch(() => {});
      }
    }

    if (!webhookConfig?.url || !webhookConfig.url.startsWith("https://")) {
      return;
    }

    const body = JSON.stringify({
      workspaceId,
      deliveredAt: new Date().toISOString(),
      count: events.length,
      events,
    });

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-SyncShelf-Event": events.length === 1 ? events[0].type : "workspace.batch",
    };

    if (webhookConfig.secret) {
      const signature = crypto
        .createHmac("sha256", webhookConfig.secret)
        .update(body)
        .digest("hex");
      headers["X-SyncShelf-Signature"] = `sha256=${signature}`;
    }

    await fetch(webhookConfig.url, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Non-blocking background delivery
  }
}

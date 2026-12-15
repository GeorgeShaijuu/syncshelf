import { z } from "zod";
import { clipboardItemTypeSchema, ClipboardItemType } from "./item";

export const WORKSPACE_SHELF_TYPES: ClipboardItemType[] = [
  "text",
  "code",
  "link",
  "image",
  "audio",
  "video",
  "file",
];

export interface WorkspaceSettings {
  maxUploadSizeMb: number;
  disabledTypes: ClipboardItemType[];
}

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  maxUploadSizeMb: 25,
  disabledTypes: [],
};

export function normalizeWorkspaceSettings(raw?: any): WorkspaceSettings {
  const rawMb = Number(raw?.maxUploadSizeMb);
  const maxUploadSizeMb =
    Number.isFinite(rawMb) && rawMb >= 1 && rawMb <= 25
      ? Math.round(rawMb)
      : 25;

  const allowedSet = new Set<string>(WORKSPACE_SHELF_TYPES);
  const disabledTypes: ClipboardItemType[] = Array.isArray(raw?.disabledTypes)
    ? Array.from(
        new Set<ClipboardItemType>(
          raw.disabledTypes.filter(
            (t: unknown): t is ClipboardItemType =>
              typeof t === "string" && allowedSet.has(t)
          )
        )
      )
    : [];

  return {
    maxUploadSizeMb,
    disabledTypes,
  };
}

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Workspace name must be at least 2 characters")
    .max(50, "Workspace name must not exceed 50 characters"),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const updateWorkspaceSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Workspace name must be at least 2 characters")
      .max(50, "Workspace name must not exceed 50 characters")
      .optional(),
    maxUploadSizeMb: z
      .number()
      .int("Max upload size must be a whole number of MB")
      .min(1, "Minimum upload limit is 1 MB")
      .max(25, "Maximum upload limit is 25 MB")
      .optional(),
    disabledTypes: z.array(clipboardItemTypeSchema).max(7).optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.maxUploadSizeMb !== undefined ||
      data.disabledTypes !== undefined,
    {
      message: "At least one workspace setting or name must be provided",
    }
  );

export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

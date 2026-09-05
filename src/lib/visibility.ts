// Which objects are switched on for this workspace.
//
// Settings → Objects lets an admin hide the parts of the CRM the workspace
// does not use (a delivery-and-billing shop with no sales pipeline, say). The
// rule every consumer follows is the same one: anything that lists objects
// lists visible ones — the sidebar, the command palette, quick actions,
// dashboard tiles, related lists, lookup fields, and the object pickers on
// the setup pages. Routes to a hidden object redirect to the dashboard.
//
// It is a display setting. Records stay in the database and automation
// rules keep firing; switching an object back on returns everything.
import { useMemo } from "react";
import { NAV_OBJECTS, OBJECTS } from "./objects";
import { useWorkspaceSettings, type WorkspaceSettings } from "./workspaceSettings";

type Visibility = Pick<WorkspaceSettings, "hiddenObjects">;

/** Bespoke pages that are one object — hidden with it. */
export const PAGE_OBJECT: Record<string, string> = {
  "/pipeline": "opportunities",
  "/tasks/board": "tasks",
  "/time_entries": "time_entries",
  "/financial": "invoices",
  "/monthly": "monthly_summaries",
};

/** The object a path is about, if any: a bespoke page or a generic /:object route. */
export function pathObject(path: string): string | undefined {
  if (PAGE_OBJECT[path]) return PAGE_OBJECT[path];
  const first = path.split("/")[1];
  return first && OBJECTS[first] ? first : undefined;
}

export function isObjectOn(settings: Visibility, name: string | undefined): boolean {
  return !name || !settings.hiddenObjects.includes(name);
}

/** The nav objects that are switched on, in registry order. */
export function useVisibleObjects(): string[] {
  const { hiddenObjects } = useWorkspaceSettings();
  return useMemo(
    () => NAV_OBJECTS.filter((n) => !hiddenObjects.includes(n)),
    [hiddenObjects],
  );
}

export function useObjectOn(name: string | undefined): boolean {
  return isObjectOn(useWorkspaceSettings(), name);
}

/**
 * A stable predicate for filtering registry entries — related lists, lookup
 * fields, nav items. `undefined` is on: an entry with no object is never
 * hidden by this setting.
 */
export function useObjectFilter(): (name: string | undefined) => boolean {
  const { hiddenObjects } = useWorkspaceSettings();
  return useMemo(
    () => (name: string | undefined) => !name || !hiddenObjects.includes(name),
    [hiddenObjects],
  );
}

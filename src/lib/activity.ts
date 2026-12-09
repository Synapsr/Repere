/**
 * Remembers, in this browser only, the last project activity a person has seen.
 * Values are server timestamps (`project.updatedAt`), so client clock skew cannot
 * create false "new activity" signals. Storage can be unavailable: callers degrade
 * to showing no signal.
 */
const KEY = "repere.seen.v1";
const LIMIT = 300;

type Seen = Record<string, string>;

export function readSeen(userId: string): Seen {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(`${KEY}:${userId}`) ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

export function markSeen(userId: string, projectId: string, updatedAt: string) {
  try {
    const seen = readSeen(userId);
    if (seen[projectId] === updatedAt) return;
    delete seen[projectId];
    seen[projectId] = updatedAt;
    // Keep the most recently viewed projects only.
    const entries = Object.entries(seen).slice(-LIMIT);
    localStorage.setItem(`${KEY}:${userId}`, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* Optional convenience only. */
  }
}

/** True when the project changed after the version this browser last displayed. */
export function hasNewActivity(seen: Seen, project: { id: string; updatedAt: string }) {
  const last = seen[project.id];
  return !!last && Date.parse(project.updatedAt) > Date.parse(last);
}

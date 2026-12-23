"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { SavedDeal } from "@/lib/homeActivities";
import { getOrInitializeSessionId } from "@/lib/browserSession";

const savedActivitiesKey = "vibeplan:saved-activities";
const savedActivitiesEvent = "vibeplan:saved-activities-change";
const REQUEST_TIMEOUT_MS = 15_000;

function readSavedIds() {
  if (typeof window === "undefined") return [];

  try {
    const parsed = JSON.parse(window.localStorage.getItem(savedActivitiesKey) || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function writeSavedIds(ids: string[]) {
  window.localStorage.setItem(savedActivitiesKey, JSON.stringify(ids));
  window.dispatchEvent(new Event(savedActivitiesEvent));
}

function subscribeToSavedIds(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(savedActivitiesEvent, onStoreChange);

  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(savedActivitiesEvent, onStoreChange);
  };
}

function getServerSnapshot() {
  return "[]";
}

function getSavedSnapshot() {
  if (typeof window === "undefined") return getServerSnapshot();
  return window.localStorage.getItem(savedActivitiesKey) || "[]";
}

function parseSavedSnapshot(snapshot: string) {
  try {
    const parsed = JSON.parse(snapshot);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

async function fetchSavedDeals(): Promise<SavedDeal[]> {
  const sessionId = encodeURIComponent(getOrInitializeSessionId());
  const response = await fetch(`/api/saved?sessionId=${sessionId}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Loading saved deals failed: ${response.status}`);
  return (await response.json()).saved;
}

async function sendSavedChange(
  method: "POST" | "DELETE",
  change: { dealIds: string[] } | { dealId: string }
) {
  const response = await fetch("/api/saved", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: getOrInitializeSessionId(), ...change }),
    // Lets the request finish if the user leaves the page.
    keepalive: true,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Updating saved deals failed: ${response.status}`);
}

// Requests run one at a time, across every component using the hook, so they cannot overtake
// each other.
let lastRequest: Promise<unknown> = Promise.resolve();

function enqueue<T>(request: () => Promise<T>) {
  const result = lastRequest.then(request);
  lastRequest = result.catch(() => {});
  return result;
}

/** How many toggles of each deal the database has not confirmed yet. */
const pendingToggles = new Map<string, number>();

export function useSavedActivities() {
  const savedSnapshot = useSyncExternalStore(
    subscribeToSavedIds,
    getSavedSnapshot,
    getServerSnapshot
  );

  const savedIds = useMemo(
    () => parseSavedSnapshot(savedSnapshot),
    [savedSnapshot]
  );

  const savedIdSet = useMemo(() => new Set(savedIds), [savedIds]);

  const [savedDeals, setSavedDeals] = useState<SavedDeal[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  // Merge localStorage and the database on mount
  useEffect(() => {
    async function syncSavedDeals() {
      const deals = await fetchSavedDeals();
      setSavedDeals(deals);

      const localIds = readSavedIds();
      const localIdSet = new Set(localIds);
      const onlyInDb = deals
        .map((deal) => deal.id)
        .filter((id) => !localIdSet.has(id) && !pendingToggles.has(id));
      if (onlyInDb.length) writeSavedIds([...localIds, ...onlyInDb]);

      // Saved while the database was unavailable. IDs it does not know stay in localStorage
      // and are tried once per page load.
      const dbIds = new Set(deals.map((deal) => deal.id));
      const onlyLocal = localIds.filter((id) => !dbIds.has(id));
      if (onlyLocal.length) {
        await sendSavedChange("POST", { dealIds: onlyLocal });
        setSavedDeals(await fetchSavedDeals());
      }
    }

    enqueue(syncSavedDeals)
      .catch((err) => {
        console.error("Failed to sync saved activities:", err);
        setError("We couldn't load all your saved activities. Please refresh to try again.");
      })
      .finally(() => setIsLoading(false));
  }, []);

  const savedActivities = useMemo(
    () => savedDeals.filter((deal) => savedIdSet.has(deal.id)),
    [savedDeals, savedIdSet]
  );

  const isSaved = useCallback(
    (activityId: string) => savedIdSet.has(activityId),
    [savedIdSet]
  );

  const toggleSaved = useCallback(async (activityId: string) => {
    const currentIds = readSavedIds();

    // Update local storage immediately for responsive UI
    writeSavedIds(
      currentIds.includes(activityId)
        ? currentIds.filter((id) => id !== activityId)
        : [activityId, ...currentIds]
    );

    pendingToggles.set(activityId, (pendingToggles.get(activityId) ?? 0) + 1);
    try {
      // Reads the state when the request runs, not when it was clicked, so after quick
      // toggles the last request always sends the final state.
      await enqueue(() =>
        readSavedIds().includes(activityId)
          ? sendSavedChange("POST", { dealIds: [activityId] })
          : sendSavedChange("DELETE", { dealId: activityId })
      );
    } catch (err) {
      console.error("Failed to update saved activity:", err);
      setError("We couldn't update your saved activities. Please try again.");
      // A failed save stays in localStorage for the next page load to upload. A failed unsave
      // is still in the database, so show it again unless another toggle is on its way.
      const ids = readSavedIds();
      if (pendingToggles.get(activityId) === 1 && !ids.includes(activityId)) {
        writeSavedIds([activityId, ...ids]);
      }
    } finally {
      const left = pendingToggles.get(activityId)! - 1;
      if (left) pendingToggles.set(activityId, left);
      else pendingToggles.delete(activityId);
    }
  }, []);

  return { savedActivities, isLoading, error, isSaved, toggleSaved };
}

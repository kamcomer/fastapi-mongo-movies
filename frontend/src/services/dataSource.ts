import { useSyncExternalStore } from "react";

/**
 * Decides whether pages show live data from the API or the saved copy that
 * ships with the site.
 *
 * The API and its database run on free plans that shut down when idle, so a
 * visitor can arrive when nothing answers. The first check picks a source
 * within CHECK_LIMIT_MS. If that is the saved copy, checks go on in the
 * background (which also wakes the API), and the visitor can move to live data
 * once it is ready. The source never changes to live by itself, because the
 * two sources hold different lists and the page would jump.
 */

export const API_BASE_URL =
  process.env.REACT_APP_API_URL || "http://localhost:8000";

/** How long the first page waits for the API before using the saved copy. */
const CHECK_LIMIT_MS = 4000;
/** How long one background check waits. A sleeping API can take minutes. */
const WAKE_LIMIT_MS = 90000;
const RETRY_DELAY_MS = 15000;
const MAX_WAKE_CHECKS = 8;

export interface SourceState {
  source: "checking" | "live" | "saved";
  /** The saved copy is showing, and the API has since started to answer. */
  liveReady: boolean;
  /** Goes up when the source changes under pages that already have data. */
  generation: number;
}

let state: SourceState = { source: "checking", liveReady: false, generation: 0 };
let firstCheck: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setState(next: Partial<SourceState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function fetchWithLimit(
  url: string,
  limitMs: number,
  init?: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limitMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** True when the API answers with a movie, so the database is up too. */
async function isLiveWorking(): Promise<boolean> {
  try {
    const response = await fetchWithLimit(
      `${API_BASE_URL}/movies/?limit=1`,
      WAKE_LIMIT_MS,
    );
    return response.ok && (await response.json()).length > 0;
  } catch {
    return false;
  }
}

async function watchForLive(check: Promise<boolean> = isLiveWorking()) {
  for (let attempt = 1; ; attempt++) {
    if (await check) {
      setState({ liveReady: true });
      return;
    }
    if (attempt === MAX_WAKE_CHECKS) return;
    await wait(RETRY_DELAY_MS);
    check = isLiveWorking();
  }
}

/** Resolves to the source to read from. The first call starts the check. */
export async function resolveSource(): Promise<"live" | "saved"> {
  if (!firstCheck) {
    const check = isLiveWorking();
    firstCheck = Promise.race([
      check,
      wait(CHECK_LIMIT_MS).then(() => false),
    ]).then((works) => {
      setState({ source: works ? "live" : "saved" });
      if (!works) watchForLive(check);
    });
  }
  await firstCheck;
  return state.source === "live" ? "live" : "saved";
}

/** The API stopped answering while live data was showing. */
export function liveFailed() {
  if (state.source !== "live") return;
  setState({
    source: "saved",
    liveReady: false,
    generation: state.generation + 1,
  });
  watchForLive();
}

/** Moves to live data, once `liveReady` is true. */
export function switchToLive() {
  setState({
    source: "live",
    liveReady: false,
    generation: state.generation + 1,
  });
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getSourceState = () => state;

export const useSourceState = () =>
  useSyncExternalStore(subscribe, getSourceState);

// Browser-side API client. Calls go to /api/v1/... on the same origin (Next.js forwards them to Express).

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: { field: string; message: string }[];
  requestId?: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: ApiErrorBody,
  ) {
    super(body.message);
    this.name = "ApiError";
  }
}

const NETWORK_ERROR: ApiErrorBody = {
  code: "NETWORK_ERROR",
  message: "Cannot reach the server. Check your connection and try again.",
};

async function send(path: string, init: RequestInit): Promise<Response> {
  return fetch(`/api/v1${path}`, {
    ...init,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...init.headers },
  });
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, json?.error ?? { code: "UNKNOWN", message: "Something went wrong." });
  }
  return json as T;
}

let refreshInFlight: Promise<boolean> | null = null;

/**
 * Asks the API for a new access token using the refresh cookie. Returns true on success.
 * Single-flight: if several requests get 401 at the same time, they all wait for ONE refresh call.
 * (Sending the same refresh token twice would look like token theft to the server.)
 */
export function refreshSession(): Promise<boolean> {
  refreshInFlight ??= send("/auth/refresh", { method: "POST" })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

/**
 * Calls the API and returns the parsed JSON body ({ data } or { data, meta }).
 * If the access token expired (401), it refreshes once and retries; if that fails, it sends the user to /login.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await send(path, init);
    if (res.status === 401 && !path.startsWith("/auth/")) {
      if (await refreshSession()) {
        res = await send(path, init);
      } else {
        // Session is gone: a full page load to /login also clears all client state.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/login");
      }
    }
  } catch {
    throw new ApiError(0, NETWORK_ERROR);
  }
  return parse<T>(res);
}

/** A safe, human-readable message for any error. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.body.message;
  return "Something went wrong. Please try again.";
}

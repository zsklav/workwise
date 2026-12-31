import type { Tokens } from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let tokens: Tokens | null = null;
let refreshing: Promise<void> | null = null;
let expired = () => {};
let sessionVersion = 0;

export function setSession(value: Tokens | null) {
  tokens = value;
  sessionVersion++;
}
export function onSessionExpired(callback: () => void) {
  expired = callback;
}

async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = "Something went wrong. Please try again.";
    try {
      const body = await response.json();
      if (typeof body.detail === "string") message = body.detail;
      else if (Array.isArray(body.detail))
        message = body.detail
          .map(
            (error: { loc?: string[]; msg?: string }) =>
              `${error.loc?.slice(1).join(" ") || "Input"}: ${error.msg || "Invalid value"}`,
          )
          .join(". ");
    } catch {
      /* use the safe fallback */
    }
    if (response.status === 429)
      message = "Too many requests. Wait a moment and try again.";
    throw new ApiError(response.status, message);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

async function refresh() {
  if (!tokens) throw new ApiError(401, "Please sign in to continue.");
  const version = sessionVersion;
  const response = await fetch("/v1/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: tokens.refresh_token }),
  });
  const next = await parse<Tokens>(response);
  if (version !== sessionVersion)
    throw new ApiError(401, "The session changed. Please try again.");
  tokens = next;
}

export async function api<T>(
  path: string,
  init: RequestInit = {},
  authenticated = false,
): Promise<T> {
  const version = sessionVersion;
  let usedToken: string | undefined;
  const send = () => {
    const headers = new Headers(init.headers);
    if (
      init.body &&
      !(init.body instanceof URLSearchParams) &&
      !(init.body instanceof FormData) &&
      !(init.body instanceof Blob) &&
      !headers.has("Content-Type")
    )
      headers.set("Content-Type", "application/json");
    usedToken = authenticated ? tokens?.access_token : undefined;
    if (usedToken) headers.set("Authorization", `Bearer ${usedToken}`);
    return fetch(`/v1${path}`, { ...init, headers });
  };
  let response: Response;
  try {
    response = await send();
  } catch {
    throw new Error("We could not connect to WorkWise. Please try again.");
  }
  if (authenticated && response.status === 401 && tokens) {
    try {
      // Another request may already have rotated the token before this 401 arrived.
      if (tokens.access_token === usedToken) {
        if (!refreshing)
          refreshing = refresh().finally(() => {
            refreshing = null;
          });
        await refreshing;
      }
      response = await send();
      if (response.status === 401) throw new ApiError(401, "Session revoked");
    } catch {
      if (version === sessionVersion) {
        setSession(null);
        expired();
      }
      throw new ApiError(401, "Your session has ended. Please sign in again.");
    }
  }
  return parse<T>(response);
}

export function query(
  values: Record<string, string | number | boolean | undefined>,
) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values))
    if (value !== undefined && value !== "") params.set(name, String(value));
  return params.size ? `?${params}` : "";
}

export function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}

// Reuse the key after an uncertain response; changed input is a new operation.
export function requestKey() {
  let previous = "",
    key = "";
  return (body: string) => {
    if (body !== previous || !key) {
      previous = body;
      key = crypto.randomUUID();
    }
    return key;
  };
}

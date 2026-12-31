// Server-only Dropbox access for pulling vendor COAs. Reads DROPBOX_APP_KEY,
// DROPBOX_APP_SECRET and DROPBOX_REFRESH_TOKEN; with any of them unset, sync is off.

export type DropboxFile = { path: string; name: string; rev: string; size: number };

/** Dropbox folders to read, each tied to the vendor whose COAs it holds. */
export const COA_FOLDERS: { folder: string; vendor: string }[] = [
  { folder: "/Synthesis Peptide COAs", vendor: "Synthesis" },
  { folder: "/Cellora Labs COAs", vendor: "Cellora Labs" },
  { folder: "/Aurakems", vendor: "Aurakems" },
  { folder: "/G3 COAs", vendor: "G3" },
];

export function dropboxConfigured(): boolean {
  return ["DROPBOX_APP_KEY", "DROPBOX_APP_SECRET", "DROPBOX_REFRESH_TOKEN"].every(
    (name) => (process.env[name]?.trim() ?? "") !== "",
  );
}

const cache = globalThis as unknown as { dropboxToken?: { value: string; expires: number } };

function secretValues(): string[] {
  return ["DROPBOX_APP_KEY", "DROPBOX_APP_SECRET", "DROPBOX_REFRESH_TOKEN"]
    .map((name) => process.env[name]?.trim() ?? "")
    .filter((value) => value !== "");
}

/** Dropbox's own wording, made safe to show: never a value the app sent, nothing token-like, kept short. */
function safeDetail(text: unknown): string {
  if (typeof text !== "string") return "";
  let detail = text;
  for (const secret of secretValues()) detail = detail.split(secret).join("[hidden]");
  // Dropbox's error codes are lowercase words; a long run with digits or capitals is a token or key.
  detail = detail
    .replace(/[A-Za-z0-9_\-.~+/=]{16,}/g, (run) => (/[0-9A-Z]/.test(run) ? "[hidden]" : run))
    .replace(/\s+/g, " ")
    .trim();
  return detail.length > 120 ? `${detail.slice(0, 117)}...` : detail;
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const payload: unknown = await response.json();
    return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function accessToken(): Promise<string> {
  const cached = cache.dropboxToken;
  if (cached && cached.expires > Date.now() + 60_000) return cached.value;
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: process.env.DROPBOX_REFRESH_TOKEN!.trim(),
    client_id: process.env.DROPBOX_APP_KEY!.trim(),
    client_secret: process.env.DROPBOX_APP_SECRET!.trim(),
  });
  const response = await fetch("https://api.dropboxapi.com/oauth2/token", { method: "POST", body });
  if (!response.ok) {
    const reply = await readJson(response);
    const code = safeDetail(reply?.error);
    const description = safeDetail(reply?.error_description);
    const said = description ? ` Dropbox said: "${description}"` : "";
    if (code === "invalid_grant") {
      throw new Error(
        `The Dropbox refresh token isn't valid. Make a new one with token_access_type=offline and save the refresh_token value in DROPBOX_REFRESH_TOKEN. (${response.status}: invalid_grant)${said}`,
      );
    }
    if (code === "invalid_client" || code === "unauthorized_client") {
      throw new Error(
        `Dropbox doesn't recognise the app key and secret together. Check DROPBOX_APP_KEY and DROPBOX_APP_SECRET against the Dropbox App Console. (${response.status}: ${code})${said}`,
      );
    }
    throw new Error(`Dropbox refused the saved sign-in (${response.status}${code ? `: ${code}` : ""}).${said}`);
  }
  const payload = (await response.json()) as { access_token: string; expires_in: number };
  cache.dropboxToken = { value: payload.access_token, expires: Date.now() + payload.expires_in * 1000 };
  return payload.access_token;
}

/** A refused Dropbox API call, carrying Dropbox's error_summary (e.g. "path/not_found/..") when it sent one. */
export class DropboxApiError extends Error {
  readonly status: number;
  readonly summary: string;
  constructor(message: string, status: number, summary: string) {
    super(message);
    this.status = status;
    this.summary = summary;
  }
}

async function apiError(what: string, response: Response): Promise<DropboxApiError> {
  if (response.status === 401) delete cache.dropboxToken;
  const summary = safeDetail((await readJson(response))?.error_summary);
  if (summary.startsWith("missing_scope")) {
    return new DropboxApiError(
      `The Dropbox app is missing a permission it needs (${response.status}: ${summary}). Turn on files.metadata.read and files.content.read in the Dropbox App Console's Permissions tab, then make a new refresh token and save it in DROPBOX_REFRESH_TOKEN, since the old one keeps the old permissions.`,
      response.status,
      summary,
    );
  }
  return new DropboxApiError(
    `Dropbox ${what} failed (${response.status}${summary ? `: ${summary}` : ""}).`,
    response.status,
    summary,
  );
}

async function rpc<T>(endpoint: string, body: unknown): Promise<T> {
  const response = await fetch(`https://api.dropboxapi.com/2/${endpoint}`, {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await apiError(endpoint, response);
  return (await response.json()) as T;
}

type ListEntry = { ".tag": string; name: string; path_display?: string; rev?: string; size?: number };
type ListPage = { entries: ListEntry[]; cursor: string; has_more: boolean };

/** Every PDF in a folder and its subfolders. */
export async function listPdfs(folder: string): Promise<DropboxFile[]> {
  const files: DropboxFile[] = [];
  let page: ListPage;
  try {
    page = await rpc<ListPage>("files/list_folder", { path: folder, recursive: true, limit: 500 });
  } catch (error) {
    if (error instanceof DropboxApiError && error.summary.startsWith("path/not_found")) {
      throw new DropboxApiError(`Folder ${folder} was not found in Dropbox.`, error.status, error.summary);
    }
    throw error;
  }
  for (;;) {
    for (const entry of page.entries) {
      if (entry[".tag"] === "file" && /\.pdf$/i.test(entry.name) && entry.path_display && entry.rev) {
        files.push({ path: entry.path_display, name: entry.name, rev: entry.rev, size: entry.size ?? 0 });
      }
    }
    if (!page.has_more) return files;
    page = await rpc<ListPage>("files/list_folder/continue", { cursor: page.cursor });
  }
}

export async function download(path: string): Promise<Uint8Array> {
  // Header values must be ASCII; Dropbox wants non-ASCII characters JSON-escaped.
  const arg = JSON.stringify({ path }).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const response = await fetch("https://content.dropboxapi.com/2/files/download", {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken()}`, "Dropbox-API-Arg": arg },
  });
  if (!response.ok) throw await apiError("download", response);
  return new Uint8Array(await response.arrayBuffer());
}

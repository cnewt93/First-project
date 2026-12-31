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
  if (!response.ok) throw new Error(`Dropbox refused the saved sign-in (${response.status}). Check the Dropbox secrets.`);
  const payload = (await response.json()) as { access_token: string; expires_in: number };
  cache.dropboxToken = { value: payload.access_token, expires: Date.now() + payload.expires_in * 1000 };
  return payload.access_token;
}

async function rpc<T>(endpoint: string, body: unknown): Promise<T> {
  const response = await fetch(`https://api.dropboxapi.com/2/${endpoint}`, {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Dropbox ${endpoint} failed (${response.status}).`);
  return (await response.json()) as T;
}

type ListEntry = { ".tag": string; name: string; path_display?: string; rev?: string; size?: number };
type ListPage = { entries: ListEntry[]; cursor: string; has_more: boolean };

/** Every PDF in a folder and its subfolders. */
export async function listPdfs(folder: string): Promise<DropboxFile[]> {
  const files: DropboxFile[] = [];
  let page = await rpc<ListPage>("files/list_folder", { path: folder, recursive: true, limit: 500 });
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
  if (!response.ok) throw new Error(`Dropbox download failed (${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}

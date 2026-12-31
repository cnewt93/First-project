import { sql } from "./db";
import { COA_MAX_BYTES } from "./coa-format";
import { extractPdfText, intakeCoa } from "./coa-inbox";
import { isPdf } from "./coas";
import { COA_FOLDERS, download, dropboxConfigured, listPdfs } from "./dropbox";

export type SyncSummary = {
  filed: number;
  held: number;
  duplicate: number;
  skipped: number;
  failed: number;
  remaining: number;
  notes: string[];
};

// Each request handles a few files so it finishes well within the host's time limit; the
// admin page calls again until nothing remains.
const FILES_PER_RUN = 6;

export async function syncDropboxCoas(stage: string): Promise<SyncSummary | { error: string }> {
  if (!dropboxConfigured()) return { error: "Dropbox is not connected. Add the three Dropbox secrets first." };
  const summary: SyncSummary = { filed: 0, held: 0, duplicate: 0, skipped: 0, failed: 0, remaining: 0, notes: [] };

  const done = new Set(
    (await sql<{ path: string; rev: string }>("select path, rev from dropbox_coa_files where app_stage = $1", [stage])).map(
      (row) => `${row.path}\n${row.rev}`,
    ),
  );
  const pending: { path: string; name: string; rev: string; size: number; vendor: string; folder: string }[] = [];
  for (const { folder, vendor } of COA_FOLDERS) {
    try {
      for (const file of await listPdfs(folder)) {
        if (!done.has(`${file.path}\n${file.rev}`)) pending.push({ ...file, vendor, folder });
      }
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Dropbox could not be read." };
    }
  }

  const record = (file: { path: string; rev: string }, outcome: string, detail: string | null) =>
    sql(
      `insert into dropbox_coa_files (app_stage, path, rev, outcome, detail) values ($1, $2, $3, $4, $5)
       on conflict (app_stage, path, rev) do update set outcome = excluded.outcome, detail = excluded.detail, synced_at = now()`,
      [stage, file.path, file.rev, outcome, detail],
    );

  for (const file of pending.slice(0, FILES_PER_RUN)) {
    const label = file.path.replace(/^\//, "");
    try {
      if (file.size > COA_MAX_BYTES) {
        await record(file, "skipped", "over 10 MB");
        summary.skipped += 1;
        summary.notes.push(`${label}: skipped, over 10 MB.`);
        continue;
      }
      const content = await download(file.path);
      if (!isPdf(content)) {
        await record(file, "skipped", "not a PDF");
        summary.skipped += 1;
        continue;
      }
      const text = await extractPdfText(content);
      // Vendor folders also collect receipts and shipping papers; only certificates are COAs.
      if (text.trim() !== "" && !/certificate of analysis/i.test(text)) {
        await record(file, "skipped", "not a certificate of analysis");
        summary.skipped += 1;
        summary.notes.push(`${label}: skipped, not a certificate of analysis.`);
        continue;
      }
      // The vendor folder stands in for the customer, as a dropped folder's name would.
      const result = await intakeCoa({
        stage,
        fileName: file.name,
        sourcePath: `${file.vendor}/${label.slice(file.folder.length + 1)}`,
        content,
      });
      if (result.status === "filed") summary.filed += 1;
      else if (result.status === "held") summary.held += 1;
      else if (result.status === "duplicate") summary.duplicate += 1;
      else {
        summary.failed += 1;
        summary.notes.push(`${label}: ${result.status === "failed" ? result.error : "the inbox is full"}.`);
        if (result.status === "full") break;
        await record(file, "failed", result.error);
        continue;
      }
      await record(file, result.status, result.status === "duplicate" ? result.where : null);
    } catch (error) {
      summary.failed += 1;
      summary.notes.push(`${label}: ${error instanceof Error ? error.message : "could not be read"}.`);
      // Recorded so one unreadable file does not block every later sync; a changed file is read again.
      await record(file, "failed", error instanceof Error ? error.message : null).catch(() => undefined);
    }
  }
  summary.remaining = Math.max(0, pending.length - FILES_PER_RUN);
  return summary;
}

export async function dropboxSyncStatus(stage: string): Promise<Record<string, number>> {
  const rows = await sql<{ outcome: string; n: string | number }>(
    "select outcome, count(*) as n from dropbox_coa_files where app_stage = $1 group by outcome",
    [stage],
  );
  return Object.fromEntries(rows.map((row) => [row.outcome, Number(row.n)]));
}

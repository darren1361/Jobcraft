"use client";
import { useEffect, useState, useRef } from "react";
import { FileText, Trash2, Upload, Loader2, Cloud, RefreshCw } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/utils";
import type { VaultDocument, DriveSyncResult } from "@/types/application";

const DOC_TYPES = ["all", "resume", "cover_letter", "reference", "other"] as const;
type DocTypeFilter = typeof DOC_TYPES[number];

const TYPE_LABELS: Record<string, string> = {
  resume: "Resume",
  cover_letter: "Cover Letter",
  reference: "Reference",
  other: "Other",
};

export default function VaultPage() {
  const [docs, setDocs] = useState<VaultDocument[]>([]);
  const [filter, setFilter] = useState<DocTypeFilter>("all");
  const [uploading, setUploading] = useState(false);
  const [uploadType, setUploadType] = useState("other");
  const [deleting, setDeleting] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Drive sync state
  const [folderUrl, setFolderUrl] = useState("");
  const [driveFolder, setDriveFolder] = useState<{ name: string; lastSynced: string | null } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState("");
  const [syncSummary, setSyncSummary] = useState("");
  const [syncError, setSyncError] = useState("");

  const loadDocs = () => fetch("/api/vault").then((r) => r.json()).then(setDocs);

  useEffect(() => {
    loadDocs();
    fetch("/api/profile")
      .then((r) => r.json())
      .then((p) => {
        if (p?.drive_folder_id)
          setDriveFolder({ name: p.drive_folder_name ?? "Drive folder", lastSynced: p.drive_last_synced_at ?? null });
      });
  }, []);

  const runSync = async (connectUrl?: string) => {
    setSyncing(true);
    setSyncError("");
    setSyncSummary("");
    let added = 0, updated = 0, unchanged = 0, processed = 0;
    let skipped: string[] = [];
    let errors: { name: string; message: string }[] = [];

    try {
      for (let i = 0; i < 50; i++) {
        const res = await fetch("/api/drive/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(i === 0 && connectUrl ? { folderUrl: connectUrl } : {}),
        });
        const data: DriveSyncResult = await res.json();
        if (!res.ok) {
          setSyncError(data.error ?? "Sync failed");
          setSyncing(false);
          return;
        }
        added += data.added;
        updated += data.updated;
        unchanged = data.unchanged;
        processed = added + updated;
        skipped = data.skippedUnsupported;
        errors = errors.concat(data.errors);
        setDriveFolder({ name: data.folderName, lastSynced: new Date().toISOString() });
        setSyncProgress(`Syncing… ${processed} processed, ${data.remaining} to go`);
        if (data.remaining <= 0) break;
      }

      const parts = [`${added} added`, `${updated} updated`, `${unchanged} unchanged`];
      if (skipped.length) parts.push(`${skipped.length} skipped (Docs-only support for Google formats)`);
      if (errors.length) parts.push(`${errors.length} failed: ${errors.map((e) => e.name).join(", ")}`);
      setSyncSummary(parts.join(", "));
      setFolderUrl("");
      await loadDocs();
    } catch (e: any) {
      setSyncError(e.message ?? "Sync failed");
    } finally {
      setSyncing(false);
      setSyncProgress("");
    }
  };

  const disconnectDrive = async () => {
    await fetch("/api/drive/sync", { method: "DELETE" });
    setDriveFolder(null);
    setSyncSummary("");
  };

  const upload = async (file: File) => {
    setUploading(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("doc_type", uploadType);
    const res = await fetch("/api/vault", { method: "POST", body: fd });
    if (res.ok) {
      const doc = await res.json();
      setDocs((prev) => [doc, ...prev]);
    }
    setUploading(false);
  };

  const deleteDoc = async (id: string) => {
    setDeleting(id);
    await fetch(`/api/vault/${id}`, { method: "DELETE" });
    setDocs((prev) => prev.filter((d) => d.id !== id));
    setDeleting(null);
  };

  const filtered = filter === "all" ? docs : docs.filter((d) => d.doc_type === filter);

  return (
    <div className="min-h-screen bg-gray-50">
      <NavBar />
      <main className="mx-auto max-w-3xl px-4 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Document Vault</h1>
          <p className="text-sm text-gray-500 mt-1">Store your existing resumes, cover letters, and reference documents.</p>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-indigo-500" />
            <h2 className="font-semibold text-gray-900 text-sm">Google Drive Sync</h2>
          </div>
          {!driveFolder ? (
            <div className="flex items-center gap-2 flex-wrap">
              <Input
                value={folderUrl}
                onChange={(e) => setFolderUrl(e.target.value)}
                placeholder="Paste your Drive folder link, e.g. https://drive.google.com/drive/folders/…"
                className="flex-1 min-w-[260px]"
                disabled={syncing}
              />
              <Button onClick={() => runSync(folderUrl)} disabled={syncing || !folderUrl.trim()} className="gap-2">
                {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cloud className="h-4 w-4" />}
                {syncing ? "Syncing…" : "Connect & Sync"}
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-sm text-gray-700">
                Connected: <span className="font-medium">{driveFolder.name}</span>
                {driveFolder.lastSynced && (
                  <span className="text-gray-400"> · last synced {formatDate(driveFolder.lastSynced)}</span>
                )}
              </span>
              <Button variant="outline" size="sm" onClick={() => runSync()} disabled={syncing} className="gap-2">
                {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                {syncing ? "Syncing…" : "Sync now"}
              </Button>
              <button onClick={disconnectDrive} disabled={syncing} className="text-xs text-gray-400 hover:text-red-500 underline">
                Disconnect
              </button>
            </div>
          )}
          {syncProgress && <p className="text-xs text-indigo-600">{syncProgress}</p>}
          {syncSummary && <p className="text-xs text-green-700">{syncSummary}</p>}
          {syncError && <p className="text-xs text-red-600">{syncError}</p>}
          <p className="text-xs text-gray-400">
            Syncs PDFs, Word docs, Google Docs and text files (with searchable text) plus images from the folder and its subfolders. Deleting a synced doc here brings it back on the next sync.
          </p>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={uploadType}
              onChange={(e) => setUploadType(e.target.value)}
              className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700"
            >
              {DOC_TYPES.filter((t) => t !== "all").map((t) => (
                <option key={t} value={t}>{TYPE_LABELS[t]}</option>
              ))}
            </select>
            <Button variant="outline" className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {uploading ? "Uploading…" : "Upload Document"}
            </Button>
            <span className="text-xs text-gray-400">PDF, Word, or TXT — max 10MB</span>
            <input ref={fileRef} type="file" accept=".pdf,.docx,.txt" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
          </div>
        </div>

        <div className="flex gap-2 flex-wrap">
          {DOC_TYPES.map((t) => (
            <button
              key={t}
              onClick={() => setFilter(t)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                filter === t ? "bg-indigo-600 text-white" : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"
              }`}
            >
              {t === "all" ? "All" : TYPE_LABELS[t]}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 bg-white p-10 text-center text-gray-500">
            {docs.length === 0 ? "No documents uploaded yet." : "No documents match this filter."}
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((doc) => (
              <div key={doc.id} className="flex items-center justify-between rounded-lg border border-gray-200 bg-white px-4 py-3">
                <div className="flex items-center gap-3">
                  <FileText className="h-5 w-5 text-indigo-400 shrink-0" />
                  <div>
                    <a href={doc.file_url} target="_blank" rel="noopener noreferrer"
                      className="font-medium text-gray-900 hover:text-indigo-600 text-sm">{doc.name}</a>
                    <p className="text-xs text-gray-500">
                      {TYPE_LABELS[doc.doc_type] ?? doc.doc_type} · {formatDate(doc.created_at)}
                      {doc.source === "drive" && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-600">
                          <Cloud className="h-3 w-3" /> Drive
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <Button
                  size="icon" variant="ghost"
                  onClick={() => deleteDoc(doc.id)}
                  disabled={deleting === doc.id}
                  className="text-gray-400 hover:text-red-500"
                >
                  {deleting === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </Button>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

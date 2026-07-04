import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import {
  getDriveClient,
  extractFolderId,
  listFolderFilesRecursive,
  downloadDriveFile,
  exportGoogleDoc,
  guessDocType,
  type DriveFileMeta,
} from "@/lib/drive";
import { extractTextFromBuffer } from "@/lib/extract";

export const maxDuration = 60;

const BATCH = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const GOOGLE_DOC_MIME = "application/vnd.google-apps.document";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function sanitizeName(name: string): string {
  return name.replace(/[^\w.\- ]+/g, "_").slice(0, 120);
}

function isGoogleAuthError(e: any): boolean {
  const code = e?.code ?? e?.response?.status;
  return code === 401 || code === 403;
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!session.access_token || session.token_error)
    return NextResponse.json(
      { error: "Google access expired — please sign out and sign in again.", reauth: true },
      { status: 401 }
    );

  const userId = session.user.email!;
  const drive = getDriveClient(session.access_token);
  const body = await req.json().catch(() => ({}));

  // First connect (or reconnect): validate the pasted URL and store the folder
  if (body.folderUrl) {
    const folderId = extractFolderId(body.folderUrl);
    if (!folderId)
      return NextResponse.json({ error: "Couldn't find a folder ID in that link. Paste the folder's URL from your browser address bar." }, { status: 400 });

    let meta;
    try {
      meta = await drive.files.get({ fileId: folderId, fields: "id,name,mimeType" });
    } catch (e: any) {
      if (isGoogleAuthError(e)) {
        const reason = e?.errors?.[0]?.reason ?? e?.response?.data?.error?.errors?.[0]?.reason;
        if (reason === "accessNotConfigured")
          return NextResponse.json({ error: "The Google Drive API is not enabled for this app. Enable it in Google Cloud Console → APIs & Services → Library." }, { status: 401 });
        return NextResponse.json({ error: "Drive access expired or missing — please sign out and sign in again to grant Drive access.", reauth: true }, { status: 401 });
      }
      return NextResponse.json({ error: "Couldn't open that folder — check the link and that it's in your Drive." }, { status: 400 });
    }
    if (meta.data.mimeType !== "application/vnd.google-apps.folder")
      return NextResponse.json({ error: "That link points to a file, not a folder." }, { status: 400 });

    const { error: upsertErr } = await supabaseAdmin.from("profiles").upsert(
      { user_id: userId, drive_folder_id: meta.data.id, drive_folder_name: meta.data.name, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
    if (upsertErr) return NextResponse.json({ error: upsertErr.message }, { status: 500 });
  }

  // Load the connected folder
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("drive_folder_id, drive_folder_name")
    .eq("user_id", userId)
    .single();

  if (!profile?.drive_folder_id)
    return NextResponse.json({ error: "No Drive folder connected. Paste your folder link first." }, { status: 400 });

  // List everything in the folder (recursively)
  let listing;
  try {
    listing = await listFolderFilesRecursive(drive, profile.drive_folder_id);
  } catch (e: any) {
    if (isGoogleAuthError(e))
      return NextResponse.json({ error: "Drive access expired — please sign out and sign in again.", reauth: true }, { status: 401 });
    return NextResponse.json({ error: `Drive listing failed: ${e.message}` }, { status: 500 });
  }

  // Diff against what we've already synced
  const { data: existingRows } = await supabaseAdmin
    .from("documents")
    .select("id, name, drive_file_id, drive_modified_time, doc_type")
    .eq("user_id", userId)
    .eq("source", "drive");

  const existing = new Map((existingRows ?? []).map((r) => [r.drive_file_id as string, r]));
  const seenIds = new Set(listing.files.map((f) => f.id));

  const skippedUnsupported: string[] = [];
  const workList: { file: DriveFileMeta; existingRow: { id: string; doc_type: string } | null }[] = [];
  let unchanged = 0;

  for (const file of listing.files) {
    const isGoogleNative = file.mimeType.startsWith("application/vnd.google-apps.");
    if (isGoogleNative && file.mimeType !== GOOGLE_DOC_MIME) {
      skippedUnsupported.push(file.name);
      continue;
    }
    if (!isGoogleNative && file.size !== null && file.size > MAX_FILE_BYTES) {
      skippedUnsupported.push(`${file.name} (over 10MB)`);
      continue;
    }
    const row = existing.get(file.id);
    if (!row) {
      workList.push({ file, existingRow: null });
    } else if (
      new Date(file.modifiedTime).toISOString() > new Date(row.drive_modified_time ?? 0).toISOString()
    ) {
      workList.push({ file, existingRow: { id: row.id, doc_type: row.doc_type } });
    } else {
      unchanged++;
    }
  }

  const missingFromDrive = (existingRows ?? [])
    .filter((r) => r.drive_file_id && !seenIds.has(r.drive_file_id))
    .map((r) => r.name as string);

  // Process one batch; the client loops while `remaining > 0`
  const batch = workList.slice(0, BATCH);
  let added = 0;
  let updated = 0;
  const errors: { name: string; message: string }[] = [];

  for (const { file, existingRow } of batch) {
    try {
      let buffer: Buffer;
      let extractedText: string | null;
      let storedName = file.name;
      let mimeType = file.mimeType;

      if (file.mimeType === GOOGLE_DOC_MIME) {
        buffer = await exportGoogleDoc(drive, file.id, DOCX_MIME);
        const textBuf = await exportGoogleDoc(drive, file.id, "text/plain");
        extractedText = textBuf.toString("utf-8").slice(0, 100_000).trim() || null;
        storedName = `${file.name}.docx`;
        mimeType = DOCX_MIME;
      } else {
        buffer = await downloadDriveFile(drive, file.id);
        extractedText = await extractTextFromBuffer(buffer, file.mimeType, file.name);
      }

      const path = `${userId}/drive/${file.id}_${sanitizeName(storedName)}`;
      const { error: uploadErr } = await supabaseAdmin.storage
        .from("documents")
        .upload(path, buffer, { contentType: mimeType, upsert: true });
      if (uploadErr) throw new Error(`storage: ${uploadErr.message}`);

      const { data: urlData } = supabaseAdmin.storage.from("documents").getPublicUrl(path);

      const common = {
        name: storedName,
        file_url: urlData.publicUrl,
        file_size: buffer.length,
        mime_type: mimeType,
        extracted_text: extractedText,
        drive_modified_time: file.modifiedTime,
      };

      // Deliberately select-then-insert/update: the (user_id, drive_file_id)
      // unique index is partial and can't be targeted by supabase-js upsert.
      if (existingRow) {
        const { error } = await supabaseAdmin
          .from("documents")
          .update(common) // doc_type preserved — user's manual re-categorization survives
          .eq("id", existingRow.id)
          .eq("user_id", userId);
        if (error) throw new Error(error.message);
        updated++;
      } else {
        const { error } = await supabaseAdmin.from("documents").insert({
          ...common,
          user_id: userId,
          source: "drive",
          drive_file_id: file.id,
          doc_type: guessDocType(file.name),
        });
        if (error) throw new Error(error.message);
        added++;
      }
    } catch (e: any) {
      errors.push({ name: file.name, message: e.message ?? String(e) });
    }
  }

  const remaining = workList.length - batch.length;
  if (remaining === 0) {
    await supabaseAdmin
      .from("profiles")
      .update({ drive_last_synced_at: new Date().toISOString() })
      .eq("user_id", userId);
  }

  return NextResponse.json({
    folderName: profile.drive_folder_name,
    total: listing.files.length,
    added,
    updated,
    unchanged,
    remaining,
    skippedUnsupported,
    missingFromDrive,
    errors,
    truncated: listing.truncated || undefined,
  });
}

export async function DELETE() {
  const session = await auth();
  if (!session?.user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { error } = await supabaseAdmin
    .from("profiles")
    .update({ drive_folder_id: null, drive_folder_name: null, drive_last_synced_at: null })
    .eq("user_id", session.user.email!);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

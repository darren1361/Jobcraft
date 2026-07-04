import { google, drive_v3 } from "googleapis";

const FOLDER_MIME = "application/vnd.google-apps.folder";
const MAX_FOLDERS = 20;
const MAX_FILES = 500;

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size: number | null;
}

export function getDriveClient(accessToken: string) {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return google.drive({ version: "v3", auth });
}

export function extractFolderId(input: string): string | null {
  const trimmed = input.trim();
  const folderMatch = trimmed.match(/\/folders\/([A-Za-z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idParam = trimmed.match(/[?&]id=([A-Za-z0-9_-]+)/);
  if (idParam) return idParam[1];
  if (/^[A-Za-z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return null;
}

export async function listFolderFilesRecursive(
  drive: drive_v3.Drive,
  folderId: string
): Promise<{ files: DriveFileMeta[]; truncated: boolean }> {
  const files: DriveFileMeta[] = [];
  const queue = [folderId];
  let foldersVisited = 0;
  let truncated = false;

  while (queue.length > 0) {
    if (foldersVisited >= MAX_FOLDERS) {
      truncated = true;
      break;
    }
    const current = queue.shift()!;
    foldersVisited++;

    let pageToken: string | undefined;
    do {
      const res = await drive.files.list({
        q: `'${current}' in parents and trashed=false`,
        fields: "nextPageToken, files(id,name,mimeType,modifiedTime,size)",
        pageSize: 1000,
        pageToken,
      });
      for (const f of res.data.files ?? []) {
        if (f.mimeType === FOLDER_MIME) {
          queue.push(f.id!);
        } else {
          if (files.length >= MAX_FILES) {
            truncated = true;
            break;
          }
          files.push({
            id: f.id!,
            name: f.name ?? "untitled",
            mimeType: f.mimeType ?? "application/octet-stream",
            modifiedTime: f.modifiedTime ?? new Date(0).toISOString(),
            size: f.size ? Number(f.size) : null,
          });
        }
      }
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken && files.length < MAX_FILES);
  }

  return { files, truncated };
}

export async function downloadDriveFile(drive: drive_v3.Drive, fileId: string): Promise<Buffer> {
  const res = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "arraybuffer" }
  );
  return Buffer.from(res.data as ArrayBuffer);
}

export async function exportGoogleDoc(
  drive: drive_v3.Drive,
  fileId: string,
  mimeType: string
): Promise<Buffer> {
  const res = await drive.files.export(
    { fileId, mimeType },
    { responseType: "arraybuffer" }
  );
  return Buffer.from(res.data as ArrayBuffer);
}

export function guessDocType(name: string): "resume" | "cover_letter" | "reference" | "other" {
  const n = name.toLowerCase();
  if (n.includes("cover")) return "cover_letter";
  if (/resume|\bcv\b/.test(n)) return "resume";
  if (/certif|reference|recommendation/.test(n)) return "reference";
  return "other";
}

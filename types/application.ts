import type { UserProfile } from "./profile";

export interface Application {
  id: string;
  user_id: string;
  job_id: string;
  cover_letter: string | null;
  tailored_resume: Partial<UserProfile> | null;
  generated_at: string;
  last_edited_at: string | null;
}

export interface VaultDocument {
  id: string;
  user_id: string;
  name: string;
  doc_type: "resume" | "cover_letter" | "reference" | "other";
  file_url: string;
  file_size: number | null;
  mime_type: string | null;
  created_at: string;
  source: "upload" | "drive";
  drive_file_id: string | null;
  drive_modified_time: string | null;
  has_text: boolean;
}

export interface DriveSyncResult {
  folderName: string;
  total: number;
  added: number;
  updated: number;
  unchanged: number;
  remaining: number;
  skippedUnsupported: string[];
  missingFromDrive: string[];
  errors: { name: string; message: string }[];
  truncated?: boolean;
  error?: string;
  reauth?: boolean;
}

const MAX_TEXT_CHARS = 100_000;

/**
 * Extract plain text from a document buffer. Returns null for images and
 * unknown binary types (unless utf8Fallback is set, which decodes anything).
 */
export async function extractTextFromBuffer(
  buffer: Buffer,
  mimeType: string,
  filename: string,
  opts: { utf8Fallback?: boolean } = {}
): Promise<string | null> {
  const name = filename.toLowerCase();
  try {
    let text: string | null = null;

    if (mimeType === "application/pdf" || name.endsWith(".pdf")) {
      const pdfParseModule = await import("pdf-parse");
      const pdfParse = (pdfParseModule as any).default ?? pdfParseModule;
      const parsed = await pdfParse(buffer);
      text = parsed.text;
    } else if (
      mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
      name.endsWith(".docx")
    ) {
      const mammoth = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer });
      text = result.value;
    } else if (
      mimeType.startsWith("text/") ||
      name.endsWith(".txt") ||
      name.endsWith(".md") ||
      opts.utf8Fallback
    ) {
      text = buffer.toString("utf-8");
    }

    if (!text || !text.trim()) return null;
    return text.slice(0, MAX_TEXT_CHARS);
  } catch {
    return null;
  }
}

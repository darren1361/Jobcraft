import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { parseResumeText } from "@/lib/ai";
import { extractTextFromBuffer } from "@/lib/extract";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const text = await extractTextFromBuffer(buffer, file.type, file.name, { utf8Fallback: true });

  if (!text) return NextResponse.json({ error: "Could not extract text from file" }, { status: 400 });

  const parsed = await parseResumeText(text);
  return NextResponse.json(parsed);
}

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";

const MAX_DOCS = 6;
const JOB_DESC_CAP = 6_000;
const PER_DOC_CAP = 4_000;
const DOCS_TOTAL_CAP = 20_000;

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const userId = session.user.email!;
  const { jobId, docIds = [] } = await req.json();
  if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 });

  const { data: job } = await supabaseAdmin
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .eq("user_id", userId)
    .single();
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("*")
    .eq("user_id", userId)
    .single();
  if (!profile)
    return NextResponse.json({ error: "Complete your profile first — the prompt is built from your real details." }, { status: 400 });

  let docsSection = "";
  if (Array.isArray(docIds) && docIds.length > 0) {
    const { data: docs } = await supabaseAdmin
      .from("documents")
      .select("name, doc_type, extracted_text")
      .in("id", docIds.slice(0, MAX_DOCS))
      .eq("user_id", userId)
      .not("extracted_text", "is", null);

    let budget = DOCS_TOTAL_CAP;
    const parts: string[] = [];
    for (const [i, doc] of (docs ?? []).entries()) {
      if (budget <= 0) break;
      let text = (doc.extracted_text as string).slice(0, Math.min(PER_DOC_CAP, budget));
      if ((doc.extracted_text as string).length > text.length) text += "\n[...document truncated]";
      budget -= text.length;
      parts.push(`--- Document ${i + 1}: "${doc.name}" (type: ${doc.doc_type}) ---\n${text}`);
    }
    if (parts.length > 0) docsSection = `\n=== MY REFERENCE DOCUMENTS ===\n${parts.join("\n\n")}\n`;
  }

  const profileSubset = {
    name: profile.name,
    email: profile.email,
    phone: profile.phone,
    location: profile.location,
    summary: profile.summary,
    work_experience: profile.work_experience,
    education: profile.education,
    skills: profile.skills,
  };

  let description: string = job.raw_description ?? `${job.title} at ${job.company}`;
  if (description.length > JOB_DESC_CAP) description = description.slice(0, JOB_DESC_CAP) + "\n[...description truncated]";

  const prompt = `You are helping me apply for a job. Draft a tailored cover letter and resume using ONLY real facts from my master profile and reference documents below. Do not invent, add, or embellish any experience, employers, titles, dates, skills, or numbers that are not present in them.

=== JOB ===
Title: ${job.title}
Company: ${job.company}
Location: ${job.location ?? "Not specified"}
Description:
${description}

=== MY MASTER PROFILE (JSON) ===
${JSON.stringify(profileSubset, null, 2)}
${docsSection}
=== WHAT TO WRITE ===
1. COVER LETTER: exactly 3 paragraphs, about 300 words total, plain text, natural confident first-person voice. It must start with "Dear Hiring Manager,". Paragraph 1: why this specific role at this company genuinely interests me — be specific. Paragraph 2: 1-2 of my most relevant real achievements with concrete results. Paragraph 3: brief, confident closing with a call to action. Do NOT use cliches like "I am excited to apply", "passionate", "dynamic", "leverage", or "synergy".
2. TAILORED RESUME: rewrite my summary to target this role. Keep work_experience and education factually identical to my profile, but reorder each job's achievements so the most relevant to this job come first (you may tighten wording, never change facts). Reorder skills most-relevant-first. Do not add or remove entries.

=== OUTPUT FORMAT — FOLLOW EXACTLY, A PROGRAM WILL PARSE YOUR REPLY ===
Reply with a SINGLE fenced code block labeled json and nothing else — no text before or after it.
The block must contain ONE valid JSON object with exactly these two keys:

{
  "cover_letter": "Dear Hiring Manager,\\n\\n<paragraph 2>\\n\\n<paragraph 3>",
  "tailored_resume": {
    "summary": "string",
    "work_experience": [
      { "id": "exp_1", "title": "string", "company": "string", "start_date": "string", "end_date": "string", "achievements": ["string", "..."] }
    ],
    "education": [
      { "id": "edu_1", "degree": "string", "institution": "string", "year": "string" }
    ],
    "skills": ["string", "..."]
  }
}

Rules:
- "cover_letter" is ONE string; separate paragraphs with \\n\\n escaped inside the string (no raw line breaks inside any JSON string).
- Reuse the "id" values from my profile where they exist; otherwise number them exp_1, exp_2 / edu_1, edu_2 in order.
- Valid JSON only: double quotes, no trailing commas, no comments. It must pass JSON.parse.`;

  return NextResponse.json({ prompt });
}

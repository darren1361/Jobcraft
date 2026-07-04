import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { parseModelJson } from "@/lib/parse-model-json";
import type { UserProfile, WorkExperience, Education } from "@/types/profile";

const REPASTE_HINT =
  'In Claude, ask it to "re-output the full answer as one valid JSON code block", then copy the entire block (including the ```json fences) and paste it here.';

function coercePastedDraft(raw: any): { coverLetter: string; tailoredResume: Partial<UserProfile> } {
  if (!raw || typeof raw !== "object") throw new Error(`The pasted JSON isn't an object. ${REPASTE_HINT}`);

  let cover = raw.cover_letter;
  if (Array.isArray(cover)) cover = cover.filter((p: any) => typeof p === "string").join("\n\n");
  if (typeof cover !== "string" || !cover.trim())
    throw new Error(`"cover_letter" is missing from the pasted JSON. ${REPASTE_HINT}`);
  const coverLetter = cover.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

  const resume = raw.tailored_resume;
  if (!resume || typeof resume !== "object" || Array.isArray(resume))
    throw new Error(`"tailored_resume" is missing from the pasted JSON. ${REPASTE_HINT}`);

  const str = (v: any) => (v == null ? "" : String(v));
  const strArr = (v: any): string[] => {
    if (Array.isArray(v)) return v.filter((s: any) => typeof s === "string").map((s: string) => s.trim()).filter(Boolean);
    if (typeof v === "string" && v.trim()) return [v.trim()];
    return [];
  };

  const work_experience: WorkExperience[] = (Array.isArray(resume.work_experience) ? resume.work_experience : [])
    .filter((e: any) => e && typeof e === "object")
    .map((e: any, i: number) => ({
      id: typeof e.id === "string" && e.id.trim() ? e.id : `exp_${i + 1}`,
      title: str(e.title),
      company: str(e.company),
      start_date: str(e.start_date),
      end_date: str(e.end_date),
      achievements: strArr(e.achievements),
    }));

  const education: Education[] = (Array.isArray(resume.education) ? resume.education : [])
    .filter((e: any) => e && typeof e === "object")
    .map((e: any, i: number) => ({
      id: typeof e.id === "string" && e.id.trim() ? e.id : `edu_${i + 1}`,
      degree: str(e.degree),
      institution: str(e.institution),
      year: str(e.year),
      ...(typeof e.gpa === "string" && e.gpa ? { gpa: e.gpa } : {}),
    }));

  const skills =
    typeof resume.skills === "string"
      ? resume.skills.split(",").map((s: string) => s.trim()).filter(Boolean)
      : strArr(resume.skills);

  return {
    coverLetter,
    tailoredResume: {
      summary: typeof resume.summary === "string" ? resume.summary.trim() : "",
      work_experience,
      education,
      skills,
    },
  };
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const userId = session.user.email!;
  const { jobId, pasted } = await req.json();
  if (!jobId || typeof pasted !== "string" || !pasted.trim())
    return NextResponse.json({ error: "jobId and pasted text are required" }, { status: 400 });

  const { data: job } = await supabaseAdmin
    .from("jobs")
    .select("id")
    .eq("id", jobId)
    .eq("user_id", userId)
    .single();
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  let coverLetter: string;
  let tailoredResume: Partial<UserProfile>;
  try {
    const raw = parseModelJson<any>(pasted);
    ({ coverLetter, tailoredResume } = coercePastedDraft(raw));
  } catch (e: any) {
    const msg = e.message?.includes("cover_letter") || e.message?.includes("tailored_resume") || e.message?.includes("isn't an object")
      ? e.message
      : `Couldn't find valid JSON in what you pasted. ${REPASTE_HINT}`;
    return NextResponse.json({ error: msg }, { status: 422 });
  }

  const { data: app, error } = await supabaseAdmin
    .from("applications")
    .upsert(
      {
        user_id: userId,
        job_id: jobId,
        cover_letter: coverLetter,
        tailored_resume: tailoredResume,
        generated_at: new Date().toISOString(),
      },
      { onConflict: "job_id" }
    )
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await supabaseAdmin.from("jobs").update({ status: "done" }).eq("id", jobId).eq("user_id", userId);

  return NextResponse.json({
    applicationId: app.id,
    coverLetter,
    tailoredResume,
  });
}

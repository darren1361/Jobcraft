"use client";
import { useEffect, useState } from "react";
import { Check, Cloud, Copy, ExternalLink, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { VaultDocument } from "@/types/application";

const MAX_SELECTED = 6;

interface Props {
  jobId: string;
  onGenerated: (coverLetter: string, tailoredResume: any, applicationId: string) => void;
  compact?: boolean;
}

export function ClaudeDraftPanel({ jobId, onGenerated, compact }: Props) {
  const [docs, setDocs] = useState<VaultDocument[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [copying, setCopying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState("");
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/vault")
      .then((r) => r.json())
      .then((all: VaultDocument[]) => {
        const withText = (Array.isArray(all) ? all : []).filter((d) => d.has_text);
        setDocs(withText);
        setSelected(
          new Set(
            withText
              .filter((d) => d.doc_type === "resume" || d.doc_type === "cover_letter")
              .slice(0, MAX_SELECTED)
              .map((d) => d.id)
          )
        );
      });
  }, []);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_SELECTED) next.add(id);
      return next;
    });
  };

  const copyPrompt = async () => {
    setCopying(true);
    setError("");
    try {
      const res = await fetch("/api/applications/prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, docIds: [...selected] }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Couldn't build the prompt");
        return;
      }
      await navigator.clipboard.writeText(data.prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e: any) {
      setError(e.message ?? "Couldn't copy the prompt");
    } finally {
      setCopying(false);
    }
  };

  const parseAndFill = async () => {
    setParsing(true);
    setError("");
    try {
      const res = await fetch("/api/applications/paste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, pasted }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Couldn't parse the draft");
        return;
      }
      onGenerated(data.coverLetter, data.tailoredResume, data.applicationId);
    } catch (e: any) {
      setError(e.message ?? "Couldn't parse the draft");
    } finally {
      setParsing(false);
    }
  };

  return (
    <div className={compact ? "space-y-3 text-left" : "space-y-3 text-left px-6"}>
      {docs.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-gray-600">
            Include from your vault (up to {MAX_SELECTED}):
          </p>
          <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
            {docs.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selected.has(d.id)}
                  onChange={() => toggle(d.id)}
                  className="rounded border-gray-300 text-indigo-600"
                />
                <span className="truncate">{d.name}</span>
                <span className="text-[10px] text-gray-400 shrink-0">{d.doc_type.replace("_", " ")}</span>
                {d.source === "drive" && <Cloud className="h-3 w-3 text-indigo-400 shrink-0" />}
              </label>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-xs text-gray-500">
          Tip: sync your Drive folder or upload documents in the Vault to include them in the prompt. Works with just your profile too.
        </p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <Button onClick={copyPrompt} disabled={copying} className="gap-2">
          {copying ? <Loader2 className="h-4 w-4 animate-spin" /> : copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied!" : "Copy prompt"}
        </Button>
        <a
          href="https://claude.ai/new"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-sm text-indigo-600 hover:underline"
        >
          Open claude.ai <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
      <p className="text-xs text-gray-500">
        Paste the prompt into a new chat with Claude (uses your Pro plan — costs nothing here), then copy Claude&apos;s full reply below.
      </p>

      <Textarea
        value={pasted}
        onChange={(e) => setPasted(e.target.value)}
        placeholder="Paste Claude's entire reply here — including the ```json block"
        className="min-h-[160px] font-mono text-xs"
      />
      {error && <p className="text-xs text-red-600 whitespace-pre-wrap">{error}</p>}
      <Button onClick={parseAndFill} disabled={parsing || !pasted.trim()} variant="outline" className="gap-2">
        {parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        Parse &amp; fill
      </Button>
    </div>
  );
}

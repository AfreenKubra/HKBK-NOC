"use client";

import * as m from "motion/react-m";
import { useState, type CSSProperties } from "react";

interface Message {
  role: "user" | "model";
  text: string;
}

const STARTERS = ["Why is my NOC stuck?", "What do I do next?"];

export function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    const next: Message[] = [...messages, { role: "user", text: question }];
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-7) }),
      });
      const data: { reply?: string; error?: string } = await response.json();
      if (data.reply) {
        setMessages([...next, { role: "model", text: data.reply }]);
        setDraft("");
      } else {
        setProblem(data.error ?? "The assistant is not available right now.");
      }
    } catch {
      setProblem("The assistant could not be reached. Everything above this box is still correct.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>Ask about your NOC</h2>
      <p className="mt-1 text-sm text-soft">
        An AI assistant (Google Gemini) that can see your status but cannot change it. Do not type personal or medical details.
      </p>
      <div aria-live="polite" className="mt-4 space-y-3">
        {messages.map((message, i) => (
          <m.p key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className={`w-fit px-4 py-3 ${message.role === "user" ? "ml-auto max-w-[85%] bg-ink text-white" : "max-w-[92%] bg-white whitespace-pre-wrap"}`}>
            {message.text}
          </m.p>
        ))}
        {busy && (
          <p className="dots text-soft">
            Checking your request
            {[0, 1, 2].map((i) => (
              <span key={i} style={{ "--i": i } as CSSProperties}>
                .
              </span>
            ))}
          </p>
        )}
        {problem && <p className="font-medium text-stop">{problem}</p>}
      </div>
      {messages.length === 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {STARTERS.map((starter) => (
            <button key={starter} type="button" disabled={busy} onClick={() => send(starter)} className="btn btn-quiet">
              {starter}
            </button>
          ))}
        </div>
      )}
      <form
        className="mt-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          send(draft);
        }}
      >
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <input id="question" value={draft} maxLength={500} onChange={(event) => setDraft(event.target.value)} className="field" />
        <button disabled={busy || !draft.trim()} className="btn">
          Ask
        </button>
      </form>
    </section>
  );
}

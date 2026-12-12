"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ClipboardCopy,
  Clock,
  LoaderCircle,
  MessageCircleQuestionMark,
} from "lucide-react";

import { useChatStore, type LastRun } from "@/store/chatStore";
import type { AgentName, Message } from "@/types";

import { MessageBubble } from "./MessageBubble";

interface MessageListProps {
  onEditUserMessage?: (index: number) => void;
  onRegenerate?: () => void;
  onFeedback?: (direction: "up" | "down", index: number) => void;
}

export const MessageList = ({
  onEditUserMessage,
  onRegenerate,
  onFeedback,
}: MessageListProps) => {
  const selectedAgent = useChatStore((s) => s.selectedAgent);
  const messages =
    useChatStore((s) => s.messagesByAgent[s.selectedAgent]) ?? [];
  const isLoading = useChatStore((s) => s.isLoading);
  const isHistoryLoading = useChatStore((s) => s.isHistoryLoading);
  const error = useChatStore((s) => s.error);
  const runStartedAt = useChatStore((s) => s.runStartedAt);
  const lastRun = useChatStore((s) => s.lastRun);
  const activeSessionId = useChatStore(
    (s) => s.agentSessions[s.selectedAgent],
  );
  // The outcome line belongs to the thread it was produced in.
  const showLastRun =
    !isLoading &&
    lastRun !== null &&
    lastRun.agent === selectedAgent &&
    (lastRun.sessionId || null) === (activeSessionId ?? null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, isLoading, showLastRun]);

  // FIX-002b: while history is in flight, show the loading indicator instead
  // of the misleading "start the conversation" empty-state.
  if (isHistoryLoading && messages.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center px-4">
        <div
          className="flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400 animate-pulse"
          role="status"
          aria-label="Loading conversation"
        >
          <span>Loading conversation…</span>
        </div>
      </div>
    );
  }

  if (messages.length === 0 && !isLoading && !error) {
    return (
      <div className="flex-1 flex items-center justify-center px-4">
        <div className="text-center max-w-md">
          <p className="text-xs font-medium tracking-[0.2em] text-zinc-500 dark:text-zinc-400 mb-3">
            CYBERIZE
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Chat with{" "}
            <span className="font-mono text-zinc-700 dark:text-zinc-300">
              {selectedAgent}
            </span>
          </h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
            Send a message to start the conversation.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-3xl mx-auto px-3 md:px-6 py-6 space-y-6">
        {messages.length > 0 && (
          <div className="flex justify-end -mt-2">
            <CopyConversationButton
              messages={messages}
              agentName={selectedAgent}
            />
          </div>
        )}
        {messages.map((message, idx) => (
          <MessageBubble
            key={idx}
            message={message}
            agentName={selectedAgent}
            isLast={idx === messages.length - 1}
            onEdit={
              message.role === "user" && onEditUserMessage
                ? () => onEditUserMessage(idx)
                : undefined
            }
            onRegenerate={
              message.role === "assistant" &&
              idx === messages.length - 1 &&
              onRegenerate
                ? onRegenerate
                : undefined
            }
            onFeedback={
              onFeedback
                ? (direction) => onFeedback(direction, idx)
                : undefined
            }
          />
        ))}
        {isLoading && (
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {selectedAgent}
            </p>
            <WorkingIndicator startedAt={runStartedAt} />
          </div>
        )}
        {showLastRun && <RunOutcomeLine run={lastRun} />}
        {error && (
          <div
            role="alert"
            className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-md px-3 py-2"
          >
            {error}
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
};

/** "45s", "2m 14s", "16m 30s" — whole seconds, measured locally. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

// Ticks once a second from the local submit time. Shows only what the browser
// actually knows: that it is still waiting, and for how long. Fixed row height
// so the thread does not jump as the indicator mounts/unmounts; the spinner
// stops rotating under prefers-reduced-motion (the text still says Working…).
const WorkingIndicator = ({ startedAt }: { startedAt: number | null }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);
  return (
    <div
      className="flex items-center gap-2.5 h-9"
      role="status"
      aria-label="Agent is working"
    >
      <LoaderCircle
        size={22}
        strokeWidth={2.5}
        aria-hidden
        className="shrink-0 text-zinc-700 dark:text-zinc-200 animate-spin motion-reduce:animate-none"
      />
      <span
        className="text-sm text-zinc-600 dark:text-zinc-300 tabular-nums"
        aria-live="off"
      >
        Working…{startedAt !== null && ` ${formatElapsed(now - startedAt)}`}
      </span>
    </div>
  );
};

// Honest end-of-run line: "Completed" only for a real reply; a timeout or
// failure states the elapsed time and that the agent may still be working.
const RunOutcomeLine = ({ run }: { run: LastRun }) => {
  const elapsed = formatElapsed(run.elapsedMs);
  if (run.outcome === "completed") {
    return (
      <p className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 -mt-3">
        <Check size={13} aria-hidden />
        <span>Completed in {elapsed}</span>
      </p>
    );
  }
  if (run.outcome === "input_required") {
    return (
      <p className="flex items-start gap-1.5 text-xs text-sky-700 dark:text-sky-400 -mt-3">
        <MessageCircleQuestionMark size={13} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          Replied in {elapsed} — needs your input. The agent asked a question
          instead of finishing the task; answer it in this chat to continue.
        </span>
      </p>
    );
  }
  const what =
    run.outcome === "timed_out"
      ? `Timed out after ${elapsed} — not completed.`
      : `Failed after ${elapsed} — not completed.`;
  return (
    <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400 -mt-3">
      <Clock size={13} className="mt-0.5 shrink-0" aria-hidden />
      <span>
        {what} The agent may still be working in the background. Check its
        outputs before resubmitting; nothing was retried automatically.
      </span>
    </p>
  );
};

function CopyConversationButton({
  messages,
  agentName,
}: {
  messages: Message[];
  agentName: AgentName;
}) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    const markdown = messages
      .map((m) => {
        const heading = m.role === "user" ? "## You" : `## ${agentName}`;
        return `${heading}\n\n${m.content}`;
      })
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // silent fail
    }
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? "Conversation copied" : "Copy conversation as Markdown"}
      title="Copy conversation as Markdown"
      className="h-8 px-2.5 flex items-center gap-1.5 rounded-md text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-600/60 transition-colors"
    >
      {copied ? <Check size={13} /> : <ClipboardCopy size={13} />}
      <span>{copied ? "Copied" : "Copy conversation"}</span>
    </button>
  );
}

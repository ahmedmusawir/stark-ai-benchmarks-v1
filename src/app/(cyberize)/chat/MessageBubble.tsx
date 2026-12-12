"use client";

import { isValidElement, type ReactElement } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import {
  oneDark,
  oneLight,
} from "react-syntax-highlighter/dist/cjs/styles/prism";
import { useTheme } from "next-themes";
import { safeWebUrl } from "@/types/workbench";

import type { AgentName, Message } from "@/types";

import MessageActions, { CopyMessageButton } from "./MessageActions";

interface MessageBubbleProps {
  message: Message;
  agentName: AgentName;
  isLast?: boolean;
  onEdit?: () => void;
  onRegenerate?: () => void;
  onFeedback?: (direction: "up" | "down") => void;
}

export const MessageBubble = ({
  message,
  agentName,
  isLast,
  onEdit,
  onRegenerate,
  onFeedback,
}: MessageBubbleProps) => {
  if (message.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1.5">
        <div className="max-w-prose px-4 py-2 rounded-2xl bg-zinc-100 dark:bg-zinc-600 text-zinc-900 dark:text-zinc-100 text-sm whitespace-pre-wrap">
          {message.content}
        </div>
        <MessageActions
          role="user"
          content={message.content}
          onEdit={onEdit}
        />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
        {agentName}
      </p>
      <AssistantMarkdown content={message.content} />
      <MessageActions
        role="assistant"
        content={message.content}
        isLast={isLast}
        onRegenerate={onRegenerate}
        onFeedback={onFeedback}
      />
    </div>
  );
};

/* ───────────────────────────── Assistant Markdown ───────────────────────────── */

export const AssistantMarkdown = ({ content, variant = "legacy" }: { content: string; variant?: "legacy" | "workbench" }) => {
  const { resolvedTheme } = useTheme();
  const workspace = variant === "workbench";
  const codeTheme = !workspace && resolvedTheme === "dark" ? oneDark : oneLight;

  const components: Components = {
    pre: ({ children }) => {
      const child = isValidElement(children) ? children as ReactElement<{ className?: string; children?: React.ReactNode }> : null;
      const language = /language-([^\s]+)/.exec(child?.props.className ?? '')?.[1] ?? 'text';
      // ReactMarkdown appends one rendering newline to the parsed code value.
      // Remove only that newline; keep source indentation, trailing spaces and blank lines.
      const codeText = String(child?.props.children ?? '').replace(/\n$/, '');
      const languageLabel = workspace && language === 'text' ? 'Plain text' : language;
      return <div className="chat-code-block my-2 rounded border border-zinc-200 dark:border-zinc-600" style={{ minWidth: 0, maxWidth: "100%", overflow: "hidden" }}><div className="chat-code-header flex items-center justify-between gap-3 px-3 py-1 text-xs"><span>{languageLabel}</span><CopyMessageButton content={codeText} label="Copy code" showLabel /></div>
        <div className="chat-code-scroll" style={{ overflowX: "auto", maxWidth: "100%" }} tabIndex={0} role="region" aria-label={`${languageLabel} code`}>
          <SyntaxHighlighter useInlineStyles={!workspace} style={codeTheme} language={language} PreTag="div" wrapLongLines={false} customStyle={{ margin: 0, padding: '1rem', fontSize: '0.85rem', borderRadius: 0, overflow: 'visible', minWidth: 'max-content', background: 'transparent' }}>{codeText}</SyntaxHighlighter>
        </div>
      </div>;
    },
    code: ({ children, className }) => <code className={workspace ? className : 'px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-600 text-zinc-800 dark:text-zinc-200 text-[0.85em] font-mono'}>{children}</code>,
    table: ({ children }) => (
      <div className="overflow-x-auto my-3">
        <table className="w-full border-collapse text-sm">{children}</table>
      </div>
    ),
    thead: ({ children }) => (
      <thead className="bg-zinc-50 dark:bg-zinc-800">{children}</thead>
    ),
    th: ({ children }) => (
      <th className="border border-zinc-200 dark:border-zinc-600 px-3 py-2 text-left font-medium">
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className="border border-zinc-200 dark:border-zinc-600 px-3 py-2">
        {children}
      </td>
    ),
    a: ({ children, href }) => (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-blue-600 dark:text-blue-400 hover:underline"
      >
        {children}
      </a>
    ),
    p: ({ children }) => (
      <p className="text-zinc-900 dark:text-zinc-100 leading-relaxed">
        {children}
      </p>
    ),
    ul: ({ children }) => (
      <ul className="list-disc list-inside space-y-1 text-zinc-900 dark:text-zinc-100">
        {children}
      </ul>
    ),
    ol: ({ children }) => (
      <ol className="list-decimal list-inside space-y-1 text-zinc-900 dark:text-zinc-100">
        {children}
      </ol>
    ),
    strong: ({ children }) => (
      <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
        {children}
      </strong>
    ),
    em: ({ children }) => (
      <em className="italic text-zinc-900 dark:text-zinc-100">{children}</em>
    ),
  };

  // Both experiences share the parser, highlighter and copy behavior. Only the
  // project workspace opts into its scoped light typography and safe references.
  const rendered: Components = workspace ? {
    pre: components.pre, code: components.code,
    table: ({ children }) => <div className="wb-table-scroll"><table>{children}</table></div>,
    a: ({ href, children }) => href && safeWebUrl(href) ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
    img: ({ alt }) => <span>[Image reference: {alt || 'image'} — not loaded]</span>,
  } : components;
  return <div className={workspace ? 'wb-markdown' : 'text-sm space-y-2'}>
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={rendered} {...(workspace ? { urlTransform: (url: string) => safeWebUrl(url) ? url : '' } : {})}>{content}</ReactMarkdown>
  </div>;
};

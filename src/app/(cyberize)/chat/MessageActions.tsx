'use client';

// Shared by legacy chat and the project workspace. Transport and ownership stay
// in the caller; this component only copies, reads or invokes scoped callbacks.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, Pencil, RotateCw, ThumbsDown, ThumbsUp, Volume2, VolumeX } from 'lucide-react';
import { isSpeechSupported, prepareSpeechText, speak, stopSpeaking } from '@/utils/speech';
interface MessageActionsProps {
  role: 'user' | 'assistant'; content: string; isLast?: boolean;
  onEdit?: () => void; onRegenerate?: () => void; onFeedback?: (direction: 'up' | 'down') => void;
  variant?: 'legacy' | 'workbench'; disabled?: boolean; editLabel?: string;
}
export default function MessageActions({ role, content, isLast, onEdit, onRegenerate, onFeedback, variant = 'legacy', disabled, editLabel = 'Edit message' }: MessageActionsProps) {
  const assistant = role === 'assistant'; const workspace = variant === 'workbench';
  return <div className={workspace ? 'wb-message-actions' : `flex items-center gap-0.5 text-zinc-500 dark:text-zinc-400 ${assistant ? '' : 'justify-end'}`}>
    <CopyMessageButton content={content} label={workspace ? assistant ? 'Copy response' : 'Copy message' : 'Copy'} showLabel={workspace} />
    {assistant && <ReadAloudButton content={content} showLabel={workspace} />}
    {assistant && !workspace && <><FeedbackButton direction="up" onClick={() => onFeedback?.('up')} /><FeedbackButton direction="down" onClick={() => onFeedback?.('down')} /></>}
    {assistant && isLast && onRegenerate && <ActionButton label="Regenerate response" onClick={onRegenerate} disabled={disabled} showLabel={workspace}><RotateCw size={15} /></ActionButton>}
    {!assistant && onEdit && <ActionButton label={editLabel} onClick={onEdit} disabled={disabled} showLabel={workspace}><Pencil size={15} /></ActionButton>}
  </div>;
}
function ActionButton({ label, onClick, disabled, children, showLabel }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode; showLabel?: boolean }) {
  return <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={`chat-action ${showLabel ? 'wb-text-action' : 'h-9 w-9 flex items-center justify-center rounded-md hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-zinc-600/60 transition-colors disabled:opacity-40 disabled:cursor-not-allowed'}`}>{children}{showLabel && <span>{label}</span>}</button>;
}
export function CopyMessageButton({ content, label = 'Copy', showLabel = false }: { content: string; label?: string; showLabel?: boolean }) {
  const [result, setResult] = useState(''); const mounted = useRef(false); const generation = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; ++generation.current; }; }, []);
  useEffect(() => { ++generation.current; setResult(''); }, [content]);
  useEffect(() => { if (result !== 'Copied') return; const timer = setTimeout(() => setResult(''), 2000); return () => clearTimeout(timer); }, [result]);
  async function copy() {
    const request = ++generation.current;
    try { await navigator.clipboard.writeText(content); if (mounted.current && request === generation.current) setResult('Copied'); }
    catch { if (mounted.current && request === generation.current) setResult('Copy unavailable. Select the text below to copy manually.'); }
  }
  return <div className="chat-copy-action"><ActionButton label={result === 'Copied' ? 'Copied' : label} onClick={() => void copy()} showLabel={showLabel}>{result === 'Copied' ? <Check size={15} /> : <Copy size={15} />}</ActionButton>
    {result && <span role="status" className="chat-action-status">{result}</span>}
    {result.startsWith('Copy unavailable') && <textarea aria-label={`${label} selectable text`} readOnly value={content} rows={4} onFocus={e => e.target.select()} />}
  </div>;
}
function ReadAloudButton({ content, showLabel }: { content: string; showLabel?: boolean }) {
  const [speaking, setSpeaking] = useState(false); const [notice, setNotice] = useState(''); const owner = useRef(false); const mounted = useRef(false);
  const supported = isSpeechSupported();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (owner.current) stopSpeaking(); }; }, []);
  useEffect(() => { if (owner.current) stopSpeaking(); setNotice(''); }, [content]);
  function read() {
    if (!supported) return;
    if (owner.current) { stopSpeaking(); setNotice('Reading stopped.'); return; }
    try {
      speak(prepareSpeechText(content), value => { owner.current = value; if (mounted.current) { setSpeaking(value); setNotice(value ? 'Reading aloud.' : 'Reading ended.'); } }, () => { if (mounted.current) setNotice('Read aloud failed. Check your browser’s speech support.'); });
    } catch { owner.current = false; setSpeaking(false); setNotice('Read aloud could not start in this browser.'); }
  }
  return <div className="chat-speech-action"><ActionButton label={speaking ? 'Stop reading' : 'Read aloud'} onClick={read} disabled={!supported} showLabel={showLabel}>{speaking ? <VolumeX size={15} /> : <Volume2 size={15} />}</ActionButton>
    {(!supported || notice) && <span role="status" className="chat-action-status">{!supported ? 'Read aloud is unavailable in this browser.' : notice}</span>}
  </div>;
}
function FeedbackButton({
  direction,
  onClick,
}: {
  direction: "up" | "down";
  onClick: () => void;
}) {
  const [clicked, setClicked] = useState(false);
  const handleClick = () => {
    setClicked(true);
    // eslint-disable-next-line no-console
    console.info(`[MessageActions] feedback: ${direction}`);
    onClick();
    window.setTimeout(() => setClicked(false), 1500);
  };
  const label = direction === "up" ? "Good response" : "Bad response";
  return (
    <ActionButton label={label} onClick={handleClick}>
      <span
        className={
          clicked ? "text-zinc-900 dark:text-zinc-100" : "text-current"
        }
      >
        {direction === "up" ? <ThumbsUp size={15} /> : <ThumbsDown size={15} />}
      </span>
    </ActionButton>
  );
}

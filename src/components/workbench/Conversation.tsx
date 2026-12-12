'use client';
import { useEffect, useRef } from 'react';
import { MessageSquare, RefreshCw, Send, LoaderCircle } from 'lucide-react';
import { agentsForUi } from '@/config/manifest';
import { ARCHITECT, type Project } from '@/types/workbench';
import { useWorkbench } from './WorkbenchProvider';
import { CopyMessageButton } from '@/app/(cyberize)/chat/MessageActions';
import { useAutoGrowTextarea } from '@/components/chat/useAutoGrowTextarea';
import { ProjectMessage } from './ProjectMessage';
import { ComposerFiles } from './ComposerFiles';

export function Conversation({ project }: { project: Project }) {
  const { store, chat, liveEnabled, workforce } = useWorkbench(); const agent = project.selectedAgent; const thread = project.threads[agent];
  const unavailable = workforce !== null && !workforce.includes(agent);
  const label = agentsForUi().find(a => a.name === agent)?.label ?? agent;
  const end = useRef<HTMLDivElement>(null); const textarea = useRef<HTMLTextAreaElement>(null);
  const pending = thread?.status === 'pending'; const uncertain = thread?.status === 'uncertain' || thread?.status === 'timed_out';
  useAutoGrowTextarea(textarea, thread?.draft ?? '', 180);
  useEffect(() => {
    if (!unavailable && thread && !thread.historyLoaded && !thread.historyLoading && thread.status !== 'pending') void chat.history(project.id, agent);
  }, [project.id, agent, thread?.id, thread?.historyLoaded, thread?.historyLoading, thread?.status, chat, unavailable]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [thread?.messages.length, pending]);
  const setDraft = (draft: string) => store.thread(project.id, agent, t => ({ ...t, draft }));
  return <div className="wb-conversation">
    <div className="wb-conversation-toolbar"><div><span className="wb-agent-avatar">{label.replace('Web ', '').slice(0, 2).toUpperCase()}</span><div><strong>{label}</strong><span>{store.mode === 'demo' ? 'Simulated conversation' : 'Project-owned conversation · runtime model unreported'}</span></div></div>
      {store.mode === 'live' && thread && <button className="wb-text-action" disabled={!thread.submitted || pending || thread.historyLoading || !liveEnabled || unavailable} onClick={() => void chat.history(project.id, agent)}><RefreshCw size={15} />Refresh history</button>}
    </div>
    <div className="wb-messages" aria-label="Conversation messages">
      {unavailable && <p role="status" className="wb-notice">{label} is unavailable. This conversation will stay with this agent. Your draft is saved.</p>}
      {!unavailable && !thread?.messages.length && !thread?.historyLoading && <div className="wb-chat-empty"><div className="wb-chat-emblem"><MessageSquare size={28} strokeWidth={1.3} /></div><p className="wb-eyebrow">{project.stage.toUpperCase()} WITH {label.toUpperCase()}</p><h2>Good work starts<br />with a clear conversation.</h2><p>Discuss the next step for <strong>{project.name}</strong>. This conversation stays with this project and agent.</p><button className="wb-prompt" onClick={() => { setDraft(`Help me plan the ${project.stage.toLowerCase()} stage for ${project.name}. Ask me what you need to know first.`); textarea.current?.focus(); }}>Help me plan the next step</button><small>Suggestions fill your draft. Only Send submits it.</small></div>}
      {store.mode === 'live' && (workforce || (process.env.NEXT_PUBLIC_HERMES_ARCHITECT === 'true' && agent === ARCHITECT)) && thread?.submitted && !thread.hermesSubmission &&
        <p className="wb-notice">This project has an earlier ADK conversation. Your next message starts a separate Hermes conversation. Previous messages stay in ADK.</p>}
      {thread?.historyLoading && <p role="status" className="wb-note">Loading this conversation’s history…</p>}
      {thread?.messages.map((message, index) => <ProjectMessage key={`${thread.id}/${index}/${message.role}`} project={project} message={message} index={index} agentLabel={label} focusComposer={() => textarea.current?.focus()} />)}
      {pending && <div className="wb-run-status" role="status"><LoaderCircle size={17} className="wb-spin" />{store.mode === 'demo' ? 'Preparing a simulated reply…' : 'Waiting for the agent. You can work in another conversation.'}</div>}
      {thread?.status === 'input_required' && <p className="wb-notice" role="status">The agent needs your input. Answer its question to continue.</p>}
      {thread?.status === 'completed' && <p className="wb-note">{store.mode === 'demo' ? 'Simulated turn finished. No work was executed.' : 'Agent reply received. This does not certify a project deliverable.'}</p>}
      {['failed', 'timed_out'].includes(thread?.status ?? '') && <p className="wb-notice">{thread?.status === 'timed_out' ? 'Timed out waiting — completion is unverified.' : 'The live request failed.'} Nothing was retried automatically. Check outputs before resubmitting.</p>}
      {thread?.error && <p role="alert" className="wb-notice">{thread.error}</p>}
      {uncertain && <div className="wb-recovery"><h3>Review before continuing</h3><p>Refresh history and check the agent’s outputs. A missing reply does not mean the work stopped.</p>{thread?.hermesSubmission ? (thread.recoverable && <button className="wb-button wb-secondary" disabled={thread.historyLoading} onClick={() => void chat.history(project.id, agent, true)}>Recover original submission</button>) : <button className="wb-button wb-secondary" onClick={() => store.thread(project.id, agent, t => ({ ...t, status: 'idle', error: 'You acknowledged the uncertain outcome. No message was resent.' }), 'Operator acknowledged uncertain run')}>I checked outputs; allow a new message</button>}</div>}
      <div ref={end} />
    </div>
    <div className="wb-composer-area">{thread?.messages.length ? <div className="wb-transcript-copy"><CopyMessageButton showLabel label="Copy conversation" content={thread.messages.map(m => `## ${m.role === 'user' ? 'You' : label}\n\n${m.content}`).join('\n\n')} /></div> : null}
      <form className="wb-composer" onSubmit={e => { e.preventDefault(); void chat.send(project.id, agent); }}><textarea ref={textarea} aria-label={`Message ${label}`} placeholder={`Message ${label}…`} rows={3} maxLength={50000} value={thread?.draft ?? ''} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!unavailable && !pending && !uncertain) void chat.send(project.id, agent); } }} /><div className="wb-composer-bottom"><ComposerFiles key={project.id} projectId={project.id} /><span>Saved locally; not sent to agent.</span><button className="wb-button" type="submit" disabled={unavailable || pending || uncertain || (!!thread?.hermesSubmission && thread.historyLoading) || !thread?.draft.trim()}><Send size={16} />Send</button></div></form>
      <p className="wb-composer-note">{store.mode === 'demo' ? 'Offline demo. Messages stay in this browser; replies are simulated.' : 'Only your message text is sent. Instructions, model preferences and context remain local.'}</p>
    </div>
  </div>;
}

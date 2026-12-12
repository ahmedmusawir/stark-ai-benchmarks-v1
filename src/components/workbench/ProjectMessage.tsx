'use client';
import { useRef, useState } from 'react';
import type { Message } from '@/types';
import type { Project } from '@/types/workbench';
import { AssistantMarkdown } from '@/app/(cyberize)/chat/MessageBubble';
import MessageActions from '@/app/(cyberize)/chat/MessageActions';
import { useWorkbench } from './WorkbenchProvider';
import { Field, Modal } from './Primitives';
export function ProjectMessage({ project, message, index, agentLabel, focusComposer }: { project: Project; message: Message; index: number; agentLabel: string; focusComposer: () => void }) {
  const { store, chat } = useWorkbench(); const agent = project.selectedAgent; const thread = project.threads[agent];
  const focusTarget = useRef<HTMLElement | null>(null); const focusDraft = useRef(false);
  const [action, setAction] = useState<'edit' | 'regenerate' | null>(null); const [edit, setEdit] = useState(message.content); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const disabled = ['pending', 'uncertain', 'timed_out'].includes(thread.status) || thread.historyLoading;
  const last = index === thread.messages.length - 1;
  // Snapshot the message object and session when the action opens. Even a history
  // refresh with identical text invalidates it; no new message can be substituted.
  const [target, setTarget] = useState({ message, session: thread.id, index });
  function open(kind: 'edit' | 'regenerate') { focusTarget.current = document.activeElement as HTMLElement; focusDraft.current = false; setTarget({ message, session: thread.id, index }); setEdit(message.content); setError(''); setNotice(''); setAction(kind); }
  return <article className={`wb-message wb-message-${message.role}`}>
    <p className="wb-message-author">{message.role === 'user' ? 'You' : agentLabel}{message.role === 'assistant' && store.mode === 'demo' && <span>Simulated</span>}</p>
    {message.role === 'assistant' ? <AssistantMarkdown content={message.content} variant="workbench" /> : <p className="wb-prewrap">{message.content}</p>}
    <Modal title={action === 'edit' ? 'Edit as a new message' : 'Regenerate as a new turn'} description={action === 'edit' ? 'The original message and server history stay unchanged. Using this draft replaces any current unsent draft.' : 'This explicitly sends the original prompt again in this conversation. Previous replies are kept. Live agents may execute work again; this does not undo the first run.'} open={action !== null} onOpenChange={value => { if (!value) setAction(null); }} trigger={<span hidden />} onCloseFocus={() => { if (focusDraft.current) focusComposer(); else focusTarget.current?.focus(); }}>
      {action === 'edit' && <Field label="Edited message draft"><textarea rows={5} maxLength={50000} value={edit} onChange={e => setEdit(e.target.value)} /></Field>}
      {error && <p role="alert" className="wb-error">{error}</p>}
      <button className="wb-button" type="button" disabled={disabled} onClick={() => {
        if (action === 'edit') {
          if (chat.editDraft(project.id, agent, target.session, target.index, target.message, edit)) { focusDraft.current = true; setAction(null); setNotice('Edited draft ready. Send explicitly to create a new turn.'); }
          else setError('This conversation changed. Close this dialog and choose the message again.');
        } else {
          // Controller validates synchronously before starting; the pending result
          // stays in the originating scope even if the operator navigates away.
          const operation = chat.regenerate(project.id, agent, target.session, target.index, target.message);
          setAction(null);
          void operation.then(accepted => { if (!accepted && store.active()) setNotice('Regeneration was not started: the original conversation changed or is not completed.'); });
        }
      }}>{action === 'edit' ? 'Use edited draft' : 'Send prompt again'}</button>
    </Modal>
    <MessageActions role={message.role} content={message.content} variant="workbench" isLast={last} disabled={disabled} editLabel="Edit as new message" onEdit={message.role === 'user' ? () => open('edit') : undefined} onRegenerate={message.role === 'assistant' && last && thread.status === 'completed' ? () => open('regenerate') : undefined} />
    {notice && <p role="status" className="wb-note">{notice}</p>}
  </article>;
}

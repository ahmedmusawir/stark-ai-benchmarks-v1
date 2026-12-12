'use client';
import { useEffect, useRef, useState } from 'react';
import { useWorkbench } from './WorkbenchProvider';
import { addProjectFiles, listProjectFiles, readProjectFile, removeProjectFile, downloadProjectFile, subscribeProjectFiles, type ProjectFile } from '@/services/workbench/projectFiles';

export function fileSize(bytes: number) { return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KiB` : `${(bytes / 1024 / 1024).toFixed(1)} MiB`; }
export function ProjectFiles({ projectId }: { projectId: string }) {
  const { store } = useWorkbench();
  const scope = { userId: store.userId, mode: store.mode, projectId };
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [busy, setBusy] = useState(true); const [error, setError] = useState(''); const [status, setStatus] = useState('');
  const version = useRef(0);
  const input = useRef<HTMLInputElement>(null); const mounted = useRef(false); const downloads = useRef<(() => void)[]>([]);
  async function reload() {
    const request = ++version.current;
    const current = await listProjectFiles(scope);
    if (request === version.current && mounted.current && store.active()) { setFiles(current); setError(''); }
  }
  useEffect(() => {
    mounted.current = true;
    const refresh = () => { void reload().catch(e => { if (mounted.current && store.active()) setError(e.message); }); };
    const unsubscribe = subscribeProjectFiles(scope, refresh);
    void reload().catch(e => { if (mounted.current && store.active()) setError(e.message); }).finally(() => { if (mounted.current) setBusy(false); });
    return () => { mounted.current = false; ++version.current; unsubscribe(); downloads.current.forEach(revoke => revoke()); };
    // Parent keys this component by user/mode/project; subscriptions never cross scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function action(work: () => Promise<void>, success: string) {
    if (busy || !store.active()) return;
    setBusy(true); setError(''); setStatus('');
    try {
      await work();
      if (!mounted.current || !store.active()) return;
      await reload();
      if (mounted.current && store.active()) setStatus(success);
    } catch (e) { if (mounted.current && store.active()) setError(e instanceof Error ? e.message : 'Local file operation failed. Retry after checking storage.'); }
    finally { if (mounted.current) setBusy(false); }
  }
  return <div className="wb-local-files">
    <p className="wb-note">Saved on this device. Not sent to agents.</p>
    <p className="wb-note">10 MiB per file · 50 MiB per project</p>
    <input ref={input} type="file" multiple hidden aria-label="Select project files" onChange={e => {
      const selection = Array.from(e.target.files ?? []); e.target.value = '';
      if (selection.length) void action(() => addProjectFiles(scope, selection), `${selection.length} file${selection.length === 1 ? '' : 's'} saved on this device.`);
    }} />
    <div className="wb-file-tools"><button className="wb-button wb-secondary" disabled={busy} onClick={() => input.current?.click()}>Add files</button><button className="wb-text-action" disabled={busy} onClick={() => void action(async () => {}, 'File list refreshed.')}>Refresh files</button></div>
    {busy && <p role="status" className="wb-note">Working with local files…</p>}
    {error && <p role="alert" className="wb-error">{error}</p>}
    {status && <p role="status" className="wb-note">{status}</p>}
    {!busy && !error && !files.length && <p className="wb-panel-empty wb-note">No files yet. Collect source documents or assets here for your own reference.</p>}
    <ul className="wb-file-list">{files.map(file => <li key={file.id}><strong>{file.name}</strong><span>{file.type} · {fileSize(file.size)}</span><div>
      <button className="wb-text-action" disabled={busy} aria-label={`Download ${file.name}`} onClick={() => void action(async () => {
        const stored = await readProjectFile(scope, file.id);
        if (mounted.current && store.active()) downloads.current.push(downloadProjectFile(stored));
      }, 'Download requested. Your browser controls where the file is saved.')}>Download</button>
      <button className="wb-text-action" disabled={busy} aria-label={`Remove file ${file.name}`} onClick={() => void action(() => removeProjectFile(scope, file.id), 'File removed from this device.')}>Remove</button>
    </div></li>)}</ul>
    {files.length > 0 && <p className="wb-note">{fileSize(files.reduce((sum, f) => sum + f.size, 0))} of 50 MiB used</p>}
    <p className="wb-note">Files are downloaded, never executed or previewed here.</p>
  </div>;
}

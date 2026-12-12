'use client';
import * as Dialog from '@radix-ui/react-dialog';
import { X, Hexagon } from 'lucide-react';
import { useId, cloneElement, type ReactElement, type ReactNode } from 'react';
import { useWorkbench } from './WorkbenchProvider';

export function Brand() { return <div className="wb-brand"><Hexagon size={29} strokeWidth={1.4} /><div><strong>STARK</strong><span>WEB FACTORY <b>V3</b></span></div></div>; }
export function ModeLabel({ hermes = false }: { hermes?: boolean }) { const { store, liveEnabled, lab } = useWorkbench(); return <span className="wb-mode">{lab ? (hermes && liveEnabled ? 'LAB MODE · Hermes' : 'LAB MODE') : store.mode === 'demo' ? 'Offline demo · simulated' : liveEnabled ? (hermes ? 'Live · Hermes' : 'Live · connection unverified') : 'Live · integration unavailable'}</span>; }
export function Modal({ title, description, trigger, children, open, onOpenChange, drawer, onCloseFocus }: { title: string; description: string; trigger: ReactNode; children: ReactNode; open: boolean; onOpenChange: (v: boolean) => void; drawer?: 'left' | 'right'; onCloseFocus?: () => void }) {
  return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Trigger asChild>{trigger}</Dialog.Trigger><Dialog.Portal>
    <Dialog.Overlay className="wb-overlay" />
    <Dialog.Content onCloseAutoFocus={onCloseFocus ? event => { event.preventDefault(); onCloseFocus(); } : undefined} className={`wb-root wb-modal ${drawer ? `wb-drawer wb-drawer-${drawer}` : ''}`}>
      <div className="wb-modal-heading"><div><Dialog.Title>{title}</Dialog.Title><Dialog.Description>{description}</Dialog.Description></div><Dialog.Close className="wb-icon" aria-label="Close dialog"><X size={20} /></Dialog.Close></div>
      {children}
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) { const id = useId(); return <div className="wb-field"><label htmlFor={id}>{label}</label>{cloneElement(children as ReactElement<{ id?: string; "aria-describedby"?: string }>, { id, "aria-describedby": hint ? `${id}-hint` : undefined })}{hint && <small id={`${id}-hint`}>{hint}</small>}</div>; }
export function LocalNote() { return <p className="wb-note">Saved locally; not applied to agent runtime. Keep credentials and secrets out of local drafts.</p>; }
export function ExternalLink({ url, children }: { url: string; children?: ReactNode }) { return <a className="wb-external" href={url} target="_blank" rel="noopener noreferrer">{children ?? url}</a>; }

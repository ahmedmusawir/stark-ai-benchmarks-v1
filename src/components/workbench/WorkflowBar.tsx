'use client';
import { useId, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { STAGES, type Stage } from '@/types/workbench';
import { useWorkbench } from './WorkbenchProvider';

export function WorkflowBar({ stage, select }: { stage: Stage; select: (stage: Stage) => void }) {
  const { store } = useWorkbench();
  const preference = store.key + ':workflow-collapsed';
  const navId = useId();
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(preference) === 'true'; }
    catch { return false; }
  });
  function toggle() {
    setCollapsed(!collapsed);
    try { localStorage.setItem(preference, String(!collapsed)); }
    catch { /* Layout can still be toggled in this tab. */ }
  }
  return <div className={`wb-stage-strip${collapsed ? ' wb-stage-compact' : ''}`}>
    <nav id={navId} aria-label="Workflow stages" hidden={collapsed}>
      {STAGES.map((item, i) => <button key={item} aria-pressed={stage === item}
        onClick={() => select(item)} className={stage === item ? 'is-active' : ''}>
        <span>{i + 1}</span>{item}
      </button>)}
    </nav>
    <div className="wb-stage-caption">
      {collapsed
        ? <strong>Stage {STAGES.indexOf(stage) + 1} of {STAGES.length} · {stage}</strong>
        : <p>Manual stage selection<span> · no automatic execution</span></p>}
      <button className="wb-stage-toggle" type="button" aria-expanded={!collapsed}
        aria-controls={navId} aria-label={collapsed ? 'Expand workflow stages' : 'Collapse workflow stages'} onClick={toggle}>
        {collapsed ? <>Expand <ChevronDown size={16} /></> : <>Collapse <ChevronUp size={16} /></>}
      </button>
    </div>
  </div>;
}

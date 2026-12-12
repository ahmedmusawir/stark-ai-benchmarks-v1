'use client';
import Link from 'next/link';
import { WorkbenchSignOut } from './WorkbenchSignOut';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PanelLeftClose, PanelRightClose, PanelRightOpen, Menu, ChevronLeft, Users, Compass, Palette, Code2, ShieldCheck, Server, Trophy } from 'lucide-react';
import { agentsForUi } from '@/config/manifest';
import { isWorkforceRole } from '@/config/workforce';
import { WorkflowBar } from './WorkflowBar';
import { STAGE_AGENTS, ARCHITECT, type Project, type Stage } from '@/types/workbench';
import { useWorkbench, useProjects } from './WorkbenchProvider';
import { ModeLabel, Modal } from './Primitives';
import { ProjectPanel } from './ProjectPanel';
import { SelectedAgentControls } from './SelectedAgentControls';
import { Conversation } from './Conversation';
const roleIcons: Record<string, typeof Compass> = { web_architect_agent: Compass, web_designer_agent: Palette, web_developer_agent: Code2, web_qa_agent: ShieldCheck, web_devops_agent: Server, web_designer_contest_agent: Trophy };
function Workforce({ project, close }: { project: Project; close?: () => void }) {
  const { store, workforce } = useWorkbench(); const [allOpen, setAllOpen] = useState(false); const agents = agentsForUi().filter(agent => workforce === null || isWorkforceRole(agent.name));
  const unavailable = (id: string) => workforce !== null && !workforce.includes(id);
  const primary = STAGE_AGENTS[project.stage];
  const selectedExtra = !primary.includes(project.selectedAgent);
  function choose(agent: string) { store.update(project.id, p => ({ ...p, selectedAgent: agent })); close?.(); }
  function label(id: string) {
    if (workforce) return agents.find(a => a.name === id)?.label.replace('Web ', '') ?? 'Unavailable';
    return id === 'web_developer_agent' ? 'Engineer' : agents.find(a => a.name === id)?.label.replace('Web ', '').replace(' Lead', '') ?? id; }
  return <div className="wb-project-nav wb-workforce"><h2 className="wb-workforce-title">Workforce</h2>
    <nav aria-label="Stage workforce">{[...primary, ...(selectedExtra ? [project.selectedAgent] : [])].map(agent => { const Icon = roleIcons[agent] ?? Compass; return <button key={agent} aria-pressed={project.selectedAgent === agent} className={project.selectedAgent === agent ? 'is-active' : ''} onClick={() => choose(agent)}><span className="wb-role-badge" aria-hidden="true"><Icon size={20} /></span><span>{label(agent)}{unavailable(agent) && <small> · Unavailable</small>}</span></button>; })}</nav>
    <Modal title="All agents" description="Each agent keeps a separate conversation in this project." open={allOpen} onOpenChange={setAllOpen} trigger={<button className="wb-all-agents"><Users size={16} />All agents</button>}>
      <div className="wb-agent-list">{agents.map(agent => <button key={agent.name} aria-pressed={project.selectedAgent === agent.name} className={project.selectedAgent === agent.name ? 'is-active' : ''} onClick={() => { setAllOpen(false); choose(agent.name); }}><span>{agent.label}</span><small>{unavailable(agent.name) ? 'Unavailable' : agent.name}</small></button>)}</div>
    </Modal>
    <SelectedAgentControls key={`${project.id}/${project.selectedAgent}`} project={project} />
  </div>;
}
export function ProjectWorkspace({ projectId }: { projectId: string }) {
  const { store, base, lab, workforce } = useWorkbench(); const projects = useProjects(); const project = projects.find(p => p.id === projectId); const router = useRouter();
  const [left, setLeft] = useState(true); const [right, setRight] = useState(true); const [navOpen, setNavOpen] = useState(false); const [contextOpen, setContextOpen] = useState(false);
  if (!project) return <main className="wb-state"><p className="wb-eyebrow">PROJECT NOT FOUND</p><h1>This project isn’t on this device.</h1><p>It may belong to another account or mode. No other conversation was substituted.</p><Link className="wb-button" href={base}>Back to projects</Link></main>;
  const stage = (s: Stage) => store.update(project.id, p => ({ ...p, stage: s, selectedAgent: STAGE_AGENTS[s].includes(p.selectedAgent) ? p.selectedAgent : ARCHITECT }), `Stage manually selected: ${s}`);
  return <div className={`wb-workspace ${left ? '' : 'wb-left-collapsed'} ${right ? '' : 'wb-right-collapsed'}`}>
    {left && <aside className="wb-left-rail"><Workforce project={project} /></aside>}
    <div className="wb-main-column"><header className="wb-workspace-header"><div className="wb-header-start">
      <button className="wb-icon wb-desktop-nav" onClick={() => setLeft(!left)} aria-label={left ? 'Collapse agent navigation' : 'Expand agent navigation'} aria-expanded={left}>{left ? <PanelLeftClose size={19} /> : <Menu size={19} />}</button>
      <div className="wb-mobile-nav"><Modal title="Workspace agents" description="Choose an agent for this project." drawer="left" open={navOpen} onOpenChange={setNavOpen} trigger={<button className="wb-icon" aria-label="Open agent navigation"><Menu size={20} /></button>}><Workforce project={project} close={() => setNavOpen(false)} /></Modal></div>
      <Link href={base} className="wb-header-back" aria-label="All projects"><ChevronLeft size={18} /></Link>
      <select className="wb-header-switch" aria-label="Switch project" value={project.id} onChange={e => router.push(`${base}/${e.target.value}`)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
    </div><div className="wb-header-actions"><ModeLabel hermes={workforce ? workforce.includes(project.selectedAgent) : process.env.NEXT_PUBLIC_HERMES_ARCHITECT === 'true' && project.selectedAgent === ARCHITECT} />{store.mode === 'live' && !lab && <WorkbenchSignOut />}
      <button className="wb-icon wb-desktop-context" onClick={() => setRight(!right)} aria-label={right ? 'Collapse project panel' : 'Expand project panel'} aria-expanded={right}>{right ? <PanelRightClose size={20} /> : <PanelRightOpen size={20} />}</button>
      <div className="wb-mobile-context"><Modal title="Project information" description="Local project context, files, deliverables and settings." drawer="right" open={contextOpen} onOpenChange={setContextOpen} trigger={<button className="wb-icon" aria-label="Open project panel"><PanelRightOpen size={20} /></button>}><ProjectPanel key={project.id} project={project} /></Modal></div>
    </div></header>
      <WorkflowBar stage={project.stage} select={stage} />
      <Conversation key={`${project.id}/${project.selectedAgent}`} project={project} />
    </div>
    {right && <aside className="wb-right-rail" aria-label="Project information"><ProjectPanel key={project.id} project={project} /></aside>}
  </div>;
}

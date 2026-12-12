'use client';
import Link from 'next/link';
import { WorkbenchSignOut } from './WorkbenchSignOut';
import { useState } from 'react';
import { Folder, Search, LayoutGrid, Globe, Sparkles } from 'lucide-react';
import { useWorkbench, useProjects } from './WorkbenchProvider';
import { Brand, ModeLabel } from './Primitives';
import { ProjectForm } from './ProjectForm';
export function ProjectLibrary() {
  const { store, base, lab } = useWorkbench(); const projects = useProjects(); const [search, setSearch] = useState('');
  const filtered = projects.filter(p => `${p.name} ${p.description} ${p.sourceUrl}`.toLowerCase().includes(search.toLowerCase())).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return <div className="wb-library">
    <header className="wb-library-bar"><Brand /><div className="wb-header-actions"><ModeLabel />{store.mode === 'live' && !lab && <WorkbenchSignOut />}</div></header>
    <main className="wb-library-main"><div className="wb-library-intro"><div><p className="wb-eyebrow">YOUR WEB FACTORY</p><h1>A home for every build.</h1><p>From the first brief to the final release. One workspace for the whole journey.</p></div><ProjectForm /></div>
      <div className="wb-library-tools"><div><LayoutGrid size={18} /><h2>Projects <span>{projects.length}</span></h2></div><label className="wb-search"><Search size={18} /><input aria-label="Search projects" placeholder="Search projects…" value={search} onChange={e => setSearch(e.target.value)} /></label></div>
      <p className="wb-note">Saved on this device{store.mode === 'demo' ? ' · Demo projects and conversations are separate from your live workspace.' : ' · Private to this account and browser. No cross-device sync.'}</p>
      {filtered.length ? <div className="wb-project-grid">{filtered.map(p => <article className="wb-project-card" key={p.id}>
        <div className="wb-card-top"><span className="wb-folder"><Folder size={24} strokeWidth={1.5} /></span><span className="wb-stage-badge">{p.stage}</span></div>
        <h2><Link href={`${base}/${p.id}`}>{p.name}</Link></h2><p>{p.description}</p>
        <div className="wb-card-source"><Globe size={14} />{p.sourceUrl ? new URL(p.sourceUrl).hostname : p.startingPoint}</div>
        <footer><span>Updated {new Date(p.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span><Link className="wb-text-link" href={`${base}/${p.id}`}>Continue</Link></footer>
      </article>)}</div> : <div className="wb-empty-library"><Folder size={38} strokeWidth={1} /><h2>{search ? 'No projects match your search.' : 'Your next website starts here.'}</h2><p>{search ? 'Try a project name, description or source site.' : 'Create a project to gather context, work with your agents and keep every handoff together.'}</p>{search ? <button className="wb-button wb-secondary" onClick={() => setSearch('')}>Clear search</button> : <ProjectForm />}</div>}
      {store.mode === 'demo' && projects.length === 0 && <div className="wb-demo-start"><Sparkles size={18} /><span>Prefer a starting point? Load two clearly labeled example projects.</span><button className="wb-text-link" onClick={() => {
        store.create({ name: 'Northline Studio · demo', description: 'A considered portfolio for an independent architecture studio. Example project; no work has been executed.', startingPoint: 'New website', sourceUrl: '', repository: '' });
        store.create({ name: 'Fieldnotes Journal · demo', description: 'Plan a WordPress conversion with a quieter reading experience. Example metadata only.', startingPoint: 'Convert WordPress', sourceUrl: 'https://example.com', repository: '' });
      }}>Load demo examples</button></div>}
      <footer className="wb-library-footer"><span>STARK WORKBENCH V3</span><span>Prepare thoughtfully. Build with intent.</span></footer>
    </main>
  </div>;
}

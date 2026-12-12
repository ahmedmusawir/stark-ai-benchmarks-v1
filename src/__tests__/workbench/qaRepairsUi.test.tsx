/** @jest-environment jsdom */
import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { createProjectStore } from '@/services/workbench/projectStore';
import { ProjectSettingsDialog } from '@/components/workbench/EnvironmentSettings';
import { ProjectFiles } from '@/components/workbench/ProjectFiles';
import { listProjectFiles } from '@/services/workbench/projectFiles';
let mockStore: ReturnType<typeof createProjectStore>;
let mockRefresh: () => void;
jest.mock('@/components/workbench/WorkbenchProvider', () => ({ useWorkbench: () => ({store:mockStore}) }));
jest.mock('@/components/workbench/Records', () => ({RecordCards:()=>null,RecordForm:()=>null}));
jest.mock('@/components/workbench/ProjectForm', () => ({ProjectForm:()=>null}));
jest.mock('@/services/workbench/projectFiles', () => ({listProjectFiles:jest.fn(),subscribeProjectFiles: (_s:unknown, cb:()=>void) => {mockRefresh=cb;return ()=>{};} }));
beforeEach(() => {
 Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});
 const data=new Map<string,string>(); mockStore=createProjectStore('ui-test','demo',{getItem:k=>data.get(k)??null,setItem:(k,v)=>{data.set(k,v);}});mockStore.hydrate(); jest.clearAllMocks();
});
afterEach(cleanup);
it('F2 normalized environment save synchronizes visible draft and enables accurate copy',async () => {
 const id=mockStore.create({name:'A',description:'Brief',startingPoint:'New website',sourceUrl:'',repository:''})!;
 function Form() { const state=React.useSyncExternalStore(mockStore.state.subscribe,mockStore.state.getState);return <ProjectSettingsDialog project={state.projects[0]}/>; }
 render(<Form/>); fireEvent.click(screen.getByRole('button',{name:'Project settings'}));
 fireEvent.change(screen.getByLabelText('Database name'),{target:{value:'  trimmed-db  '}});
 fireEvent.click(screen.getByRole('button',{name:'Save environment details'}));
 expect(mockStore.state.getState().projects[0].environments.values.Local.database.name).toBe('trimmed-db');
 expect(screen.getByLabelText('Database name')).toHaveValue('trimmed-db');
 expect(screen.queryByText(/Unsaved environment edits/)).not.toBeInTheDocument();
 const writeText=jest.fn().mockResolvedValue(undefined); Object.defineProperty(navigator,'clipboard',{value:{writeText},configurable:true});
 fireEvent.click(screen.getByRole('button',{name:'Copy environment summary'}));
 await waitFor(()=>expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Database name: trimmed-db')));
});
it('F4 successful subscription reload clears the previous list error',async () => {
 (listProjectFiles as jest.Mock).mockRejectedValueOnce(new Error('Storage temporarily unavailable'));
 render(<ProjectFiles projectId="project-a"/>);
 await screen.findByRole('alert');
 (listProjectFiles as jest.Mock).mockResolvedValueOnce([]);
 await act(async()=>{mockRefresh();});
 expect(screen.queryByRole('alert')).not.toBeInTheDocument(); expect(screen.getByText(/No files yet/)).toBeVisible();
});

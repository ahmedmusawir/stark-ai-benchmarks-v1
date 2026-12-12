jest.mock('@/utils/supabase/middleware', () => ({ updateSession: jest.fn() }));
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { updateSession } from '@/utils/supabase/middleware';
const mock = updateSession as jest.Mock;
beforeEach(() => mock.mockReset());
it.each(['/demo/workbench', '/demo/workbench/project-id'])('only offline demo skips auth: %s', async path => {
  await proxy(new NextRequest(`http://localhost${path}`)); expect(mock).not.toHaveBeenCalled();
});
it.each(['/demo', '/demo/workbench-other', '/projects', '/projects/project-id', '/chat', '/api/agent/run', '/api/agent/history', '/api/agent/instructions'])('retains existing auth middleware: %s', async path => {
  const request = new NextRequest(`http://localhost${path}`); await proxy(request); expect(mock).toHaveBeenCalledWith(request);
});

// Public role IDs only. Provider routes and credentials belong to the server.
export const WORKFORCE = [
  'web_architect_agent', 'web_designer_agent', 'web_developer_agent', 'web_qa_agent', 'web_devops_agent',
] as const;
export type WorkforceRole = typeof WORKFORCE[number];
export function isWorkforceRole(id: string): id is WorkforceRole {
  return WORKFORCE.some(role => role === id);
}

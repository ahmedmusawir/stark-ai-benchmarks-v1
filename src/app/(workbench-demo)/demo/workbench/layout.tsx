import { WorkbenchProvider } from '@/components/workbench/WorkbenchProvider';
export const metadata = { title: 'Offline demo · Stark Workbench V3', robots: { index: false } };
export default function DemoWorkbenchLayout({ children }: { children: React.ReactNode }) {
  return <WorkbenchProvider userId="offline-demo" mode="demo">{children}</WorkbenchProvider>;
}

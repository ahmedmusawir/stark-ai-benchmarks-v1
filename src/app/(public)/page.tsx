import { redirect } from 'next/navigation';
// Normal entry always reaches V3; /chat retains the existing authenticated role gate.
export default function Home() { redirect('/chat'); }

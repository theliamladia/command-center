import { redirect } from 'next/navigation';
import { isSignedIn } from '@/lib/auth';
import Dashboard from './dashboard';

export const dynamic = 'force-dynamic';

export default async function Home() {
  if (!(await isSignedIn())) redirect('/login');
  return <Dashboard />;
}

import { isSignedIn } from '@/lib/auth';
import page from '@/lib/verucaPage';
export const dynamic = 'force-dynamic';
export async function GET(request) {
  if (!(await isSignedIn())) return Response.redirect(new URL('/', request.url), 302);
  return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "frame-ancestors 'self'" } });
}

import { isSignedIn, isPushAllowed } from '@/lib/auth';
import { getImage } from '@/lib/coo';
export const dynamic = 'force-dynamic';
export async function GET(request, { params }) {
  if (!isPushAllowed(request) && !(await isSignedIn())) return new Response('signed out', { status: 401 });
  const img = await getImage((await params).id);
  if (!img) return new Response('not found', { status: 404 });
  return new Response(Buffer.from(img.data, 'base64'), { headers: { 'content-type': img.mime, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
}

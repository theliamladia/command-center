import { NextResponse } from 'next/server';
import { bearerOk, BASE } from '@/lib/oauth';
import { listTools, callTool, INSTRUCTIONS } from '@/lib/mcp';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

function unauthorized() {
  return new NextResponse(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: { 'content-type': 'application/json', 'www-authenticate': `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource"` },
  });
}

async function handle(msg) {
  const { id, method, params } = msg || {};
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (method === 'initialize') {
    const v = VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0];
    return ok({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'command-center', version: '1.0.0' }, instructions: INSTRUCTIONS });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: listTools() });
  if (method === 'tools/call') {
    try {
      const out = await callTool(params?.name, params?.arguments || {});
      const isError = Boolean(out && typeof out === 'object' && !Array.isArray(out) && out.error);
      return ok({ content: [{ type: 'text', text: JSON.stringify(out ?? { ok: true }) }], isError });
    } catch (e) {
      return ok({ content: [{ type: 'text', text: 'Error: ' + String(e.message || e) }], isError: true });
    }
  }
  if (typeof method === 'string' && method.startsWith('notifications/')) return null;
  return fail(-32601, 'Method not found');
}

export async function POST(request) {
  if (!(await bearerOk(request))) return unauthorized();
  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 });
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(handle))).filter(Boolean);
    return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
  }
  const out = await handle(body);
  return out ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
}

export async function GET(request) {
  if (!(await bearerOk(request))) return unauthorized();
  return new NextResponse(null, { status: 405, headers: { allow: 'POST' } });
}

export function DELETE() {
  return new NextResponse(null, { status: 405 });
}

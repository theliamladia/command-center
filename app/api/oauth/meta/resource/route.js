import { NextResponse } from 'next/server';
import { resourceMetadata } from '@/lib/oauth';
export const dynamic = 'force-dynamic';
export function GET() { return NextResponse.json(resourceMetadata(), { headers: { 'access-control-allow-origin': '*' } }); }

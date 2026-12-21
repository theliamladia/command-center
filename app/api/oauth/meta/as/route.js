import { NextResponse } from 'next/server';
import { asMetadata } from '@/lib/oauth';
export const dynamic = 'force-dynamic';
export function GET() { return NextResponse.json(asMetadata(), { headers: { 'access-control-allow-origin': '*' } }); }

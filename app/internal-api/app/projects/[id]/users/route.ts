import { NextRequest, NextResponse } from 'next/server';
import { jsonError, listProjectUsersForUser, requireAppUser } from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser(request);
    const { id } = await params;
    const appOrigin = String(request.headers.get('origin') || request.nextUrl.origin).replace(/\/+$/, '');
    return NextResponse.json(await listProjectUsersForUser(user.id, String(id || '').trim(), appOrigin));
  } catch (error) {
    return jsonError(error, 'Could not load project users');
  }
}

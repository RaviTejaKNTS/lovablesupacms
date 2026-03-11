import { NextRequest, NextResponse } from 'next/server';
import { createProjectInviteForUser, jsonError, requireAppUser } from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser(request);
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const appOrigin = String(request.headers.get('origin') || request.nextUrl.origin).replace(/\/+$/, '');
    return NextResponse.json(await createProjectInviteForUser(user, String(id || '').trim(), body, appOrigin));
  } catch (error) {
    return jsonError(error, 'Could not create invite');
  }
}

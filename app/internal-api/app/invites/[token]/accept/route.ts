import { NextRequest, NextResponse } from 'next/server';
import { acceptProjectInviteForUser, jsonError, requireAppUser } from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const user = await requireAppUser(request);
    const { token } = await params;
    return NextResponse.json(await acceptProjectInviteForUser(user, String(token || '').trim()));
  } catch (error) {
    return jsonError(error, 'Could not accept invite');
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { jsonError, requireAppUser, revokeProjectInviteForUser } from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string; inviteId: string }> }) {
  try {
    const user = await requireAppUser(request);
    const { id, inviteId } = await params;
    await revokeProjectInviteForUser(user.id, String(id || '').trim(), String(inviteId || '').trim());
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error, 'Could not revoke invite');
  }
}

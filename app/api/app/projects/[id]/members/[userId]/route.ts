import { NextRequest, NextResponse } from 'next/server';
import { jsonError, removeProjectMemberForUser, requireAppUser, updateProjectMemberRoleForUser } from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; userId: string }> }) {
  try {
    const user = await requireAppUser(request);
    const { id, userId } = await params;
    const body = await request.json().catch(() => ({}));
    await updateProjectMemberRoleForUser(user.id, String(id || '').trim(), String(userId || '').trim(), body?.role);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error, 'Could not update member role');
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string; userId: string }> }) {
  try {
    const user = await requireAppUser(request);
    const { id, userId } = await params;
    await removeProjectMemberForUser(user.id, String(id || '').trim(), String(userId || '').trim());
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error, 'Could not remove project member');
  }
}

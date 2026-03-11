import { NextRequest, NextResponse } from 'next/server';
import {
  disconnectManagedSupabaseOAuthSessionForUser,
  getManagedSupabaseOAuthSessionForUser,
  jsonError,
  requireAppUser,
} from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser(request);
    const { id } = await context.params;
    const sessionId = request.cookies.get('cms_sid')?.value;
    return NextResponse.json(await getManagedSupabaseOAuthSessionForUser(user.id, id, { browserSessionId: sessionId }));
  } catch (error) {
    return jsonError(error, 'Could not load linked Supabase account');
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser(request);
    const { id } = await context.params;
    return NextResponse.json(await disconnectManagedSupabaseOAuthSessionForUser(user.id, id));
  } catch (error) {
    return jsonError(error, 'Could not disconnect linked Supabase account');
  }
}

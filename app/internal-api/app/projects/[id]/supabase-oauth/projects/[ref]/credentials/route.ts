import { NextRequest, NextResponse } from 'next/server';
import {
  getManagedSupabaseProjectCredentialsForUser,
  jsonError,
  requireAppUser,
} from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function GET(request: NextRequest, context: { params: Promise<{ id: string; ref: string }> }) {
  try {
    const user = await requireAppUser(request);
    const { id, ref } = await context.params;
    const preferBrowserSession = String(request.nextUrl.searchParams.get('prefer_browser') || '').trim() === '1';
    const sessionId = request.cookies.get('cms_sid')?.value;

    return NextResponse.json(
      await getManagedSupabaseProjectCredentialsForUser(user.id, id, ref, {
        preferBrowserSession,
        browserSessionId: sessionId,
      }),
    );
  } catch (error) {
    return jsonError(error, 'Could not fetch linked Supabase project credentials');
  }
}

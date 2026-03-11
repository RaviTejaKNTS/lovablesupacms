import { NextRequest, NextResponse } from 'next/server';
import { jsonError, requireAppUser, saveProjectForUser } from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const user = await requireAppUser(request);
    const body = await request.json().catch(() => ({}));
    return NextResponse.json(await saveProjectForUser(user, body?.project));
  } catch (error) {
    return jsonError(error, 'Could not save project');
  }
}

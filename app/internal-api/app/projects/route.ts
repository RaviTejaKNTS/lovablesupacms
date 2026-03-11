import { NextRequest, NextResponse } from 'next/server';
import { jsonError, listProjectsForUser, requireAppUser } from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAppUser(request);
    return NextResponse.json(await listProjectsForUser(user.id));
  } catch (error) {
    return jsonError(error, 'Could not load projects');
  }
}

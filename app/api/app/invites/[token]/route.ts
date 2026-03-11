import { NextRequest, NextResponse } from 'next/server';
import { getProjectInvitePreview, jsonError } from '@/app/api/_lib/control-plane';

export const runtime = 'nodejs';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    return NextResponse.json(await getProjectInvitePreview(String(token || '').trim()));
  } catch (error) {
    return jsonError(error, 'Could not load invite');
  }
}

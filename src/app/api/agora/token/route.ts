import { NextRequest, NextResponse } from 'next/server';
import { RtcTokenBuilder, RtcRole } from 'agora-token';

const APP_ID = process.env.AGORA_APP_ID ?? 'fa1b8525b15f4ab7a48ba7899898fc22';
const APP_CERTIFICATE = process.env.AGORA_APP_CERTIFICATE ?? '';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const channelName = searchParams.get('channel');
  const uidStr = searchParams.get('uid') ?? '0';
  // Compat : anciennes apps (role=publisher) et nouvelles (as=prof|eleve) → tous publient
  const role = (searchParams.get('role') === 'publisher' || searchParams.get('as')) ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;

  if (!channelName) {
    return NextResponse.json({ error: 'channel is required' }, { status: 400 });
  }

  if (!APP_CERTIFICATE) {
    return NextResponse.json({ error: 'AGORA_APP_CERTIFICATE not configured' }, { status: 500 });
  }

  const uid = parseInt(uidStr, 10);
  // Token valide 1 heure
  const expirationTimeInSeconds = 3600;
  const currentTimestamp = Math.floor(Date.now() / 1000);
  const privilegeExpiredTs = currentTimestamp + expirationTimeInSeconds;

  const token = RtcTokenBuilder.buildTokenWithUid(
    APP_ID,
    APP_CERTIFICATE,
    channelName,
    uid,
    role,
    privilegeExpiredTs,
    privilegeExpiredTs
  );

  return NextResponse.json({ token, appId: APP_ID });
}

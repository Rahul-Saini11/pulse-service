import { getUsage } from '../../../lib/usage';
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  try {
    return Response.json(getUsage({ service: params.get('service') || undefined, q: params.get('q') || undefined, from: params.get('from') || undefined, to: params.get('to') || undefined }));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Unable to load usage.' }, { status: 400 });
  }
}

import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const json = (statusCode: number, body: unknown): APIGatewayProxyResultV2 =>
  ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function handler(e: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  if (e.rawPath === '/health') return json(200, { ok: true });
  return json(404, { error: 'not found' });
}

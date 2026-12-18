/** AppSync Events subscriber: calls `onChange` the moment the server says this trip changed. Polling stays on as the fallback. */
const HTTP = import.meta.env.VITE_EVENTS_HTTP as string | undefined;
const RT = import.meta.env.VITE_EVENTS_RT as string | undefined;
const KEY = import.meta.env.VITE_EVENTS_KEY as string | undefined;

/** Realtime configured: polling can relax to a slow safety net. */
export const LIVE = !!(HTTP && RT && KEY);

export const authProtocol = (host: string, key: string) =>
  'header-' + btoa(JSON.stringify({ host, 'x-api-key': key })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function onTripChange(channel: string, onChange: () => void): () => void {
  if (!HTTP || !RT || !KEY || typeof WebSocket === 'undefined') return () => {};
  let ws: WebSocket | undefined, closed = false, retry: number | undefined;
  const connect = () => {
    ws = new WebSocket(`wss://${RT}/event/realtime`, ['aws-appsync-event-ws', authProtocol(HTTP, KEY)]);
    ws.onopen = () => ws!.send(JSON.stringify({ type: 'connection_init' }));
    ws.onmessage = m => {
      const msg = JSON.parse(m.data);
      if (msg.type === 'connection_ack') ws!.send(JSON.stringify({ type: 'subscribe', id: crypto.randomUUID(), channel: `/trips/${channel}`, authorization: { host: HTTP, 'x-api-key': KEY } }));
      else if (msg.type === 'data') onChange();
    };
    ws.onclose = () => { if (!closed) retry = window.setTimeout(connect, 5000); };
  };
  connect();
  return () => { closed = true; clearTimeout(retry); ws?.close(); };
}

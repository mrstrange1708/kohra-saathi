/** Owner's after-incident summary. Bedrock writes it when available; every number must come from the record or we use the template. */
const NUM = /\d+(?:[.:]\d+)?/g;
const ist = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const numbersBacked = (text: string, facts: string) => {
  const ok = new Set(facts.match(NUM) ?? []);
  return (text.match(NUM) ?? []).every(n => ok.has(n));
};

export type Llm = (prompt: string) => Promise<string>;

export async function summarize(inc: any, trip: any, llm?: Llm): Promise<{ text: string; by: 'bedrock' | 'template' }> {
  const tl: { at: string; event: string; vis?: number }[] = inc.timeline ?? [];
  const when = (e: string) => tl.find(t => t.event === e);
  const stopped = when('STOPPED'), resumed = when('RESUMED');
  const vis = inc.hazard?.fused?.visM, stop = inc.stop?.kind !== 'NONE' ? inc.stop?.name : undefined;
  const waitH = stopped && resumed ? Math.round((Date.parse(resumed.at) - Date.parse(stopped.at)) / 36e5 * 10) / 10 : undefined;

  const text = [
    `${trip.driverName} was warned of fog${vis !== undefined ? ` (${vis} m)` : ''}${inc.hazardKm ? ` at km ${inc.hazardKm}` : ''}.`,
    when('OWNER_APPROVED') ? `You allowed the stop.` : when('OWNER_SILENT') ? `You did not answer, so he stopped anyway.` : '',
    stopped ? `He parked${stop ? ` at ${stop}` : ' off the road'} at ${ist(stopped.at)}.` : '',
    resumed ? `He moved again at ${ist(resumed.at)}${resumed.vis ? ` when visibility reached ${resumed.vis} m` : ''}${waitH ? `, after ${waitH} h` : ''}.` : '',
  ].filter(Boolean).join(' ');
  if (!llm) return { text, by: 'template' };

  const facts = [text, ...tl.map(t => ist(t.at)), inc.stop?.km].join(' ');
  try {
    const out = (await llm(`Rewrite this fog incident record as two short, warm sentences for a truck fleet owner. Use only these facts; do not add any number.\n${text}`)).trim();
    if (out && numbersBacked(out, facts)) return { text: out, by: 'bedrock' };
  } catch (e) { console.error('summary llm', e); }
  return { text, by: 'template' };
}

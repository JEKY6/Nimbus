export async function onRequestGet({ request, env }) {
  const user = new URL(request.url).searchParams.get('user') || '';
  if (!/^[\w-]{2,16}$/.test(user)) return fail('Neplatné meno.', 400);
  if (!env.MAL_CLIENT_ID) return fail('Na Cloudflare chýba MAL_CLIENT_ID.', 500);
  const list = [];
  for (let offset = 0; offset < 5000; offset += 1000) {
    const res = await fetch(
      `https://api.myanimelist.net/v2/users/${user}/animelist?fields=list_status&limit=1000&nsfw=true&offset=${offset}`,
      { headers: { 'X-MAL-CLIENT-ID': env.MAL_CLIENT_ID } });
    if (!res.ok) return fail(`MyAnimeList vrátil chybu ${res.status}. Skontroluj meno, či je zoznam verejný, a Client ID.`, 502);
    const data = await res.json();
    for (const x of data.data) list.push({ id: x.node.id, score: x.list_status.score, status: x.list_status.status });
    if (!data.paging?.next) break;
  }
  return Response.json(list, { headers: { 'Cache-Control': 'public, max-age=600' } });
}
const fail = (error, status) => Response.json({ error }, { status });

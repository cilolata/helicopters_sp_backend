export default {
  async fetch(request) {
    const url = new URL(request.url);
    const target = 'https://api.adsb.lol' + url.pathname + url.search;

    const response = await fetch(target, {
      headers: {
        'User-Agent': 'helicopters-radar/1.0',
        'Accept': 'application/json',
      },
    });

    const body = await response.text();

    return new Response(body, {
      status: response.status,
      headers: { 'Content-Type': 'application/json' },
    });
  },
};

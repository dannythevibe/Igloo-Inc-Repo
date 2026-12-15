export default {
  async fetch(request, env) {
    const res = await env.ASSETS.fetch(request);
    // Single-page routes (e.g. /id for TOSL ID) have no file of their own:
    // serve the app shell for page navigations that would otherwise 404.
    if (res.status === 404 && request.method === "GET") {
      const url = new URL(request.url);
      const isPage = !url.pathname.includes(".") && (request.headers.get("accept") || "").includes("text/html");
      if (isPage) {
        const shell = await env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
        return new Response(shell.body, { status: 200, headers: shell.headers });
      }
    }
    return res;
  },
};

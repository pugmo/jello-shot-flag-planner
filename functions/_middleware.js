// Self-reported request counts, not verified identities or unique people.
// Only persist the names and routes we recognize. Never collect raw user
// agents, IP addresses, referrers, query strings, photos or request bodies.
const agents = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot',
  'Claude-User', 'Claude-Agent', 'PerplexityBot', 'Perplexity-User', 'Google-CloudVertexBot',
  'GoogleAgent-Mariner', 'Amazonbot', 'Applebot', 'Bytespider', 'CCBot',
  // Keep ordinary search crawling separate by name for SEO monitoring.
  'Googlebot', 'Bingbot', 'PetalBot',
];
const agentPattern = new RegExp('\\b(' + agents.join('|') + ')\\b', 'i');
const pages = new Set(['/', '/index.html', '/llms.txt', '/robots.txt', '/sitemap.xml', '/agents', '/agents/']);

async function count(db, agent, path) {
  // No binding needed for the planner. Live Pages logs also work on their own.
  if (!db) return console.info('Crawler request', agent, path);
  await db.prepare(`INSERT INTO crawler_requests(day, agent, path)
    VALUES(date('now'), ?, ?) ON CONFLICT(day, agent, path)
    DO UPDATE SET requests = requests + 1`).bind(agent, path).run();
}

export function onRequest({ request, env, waitUntil, next }) {
  const path = new URL(request.url).pathname;
  if (request.method === 'GET' && pages.has(path)) {
    const match = agentPattern.exec(request.headers.get('User-Agent') || '');
    if (match) {
      const name = agents.find(agent => agent.toLowerCase() === match[1].toLowerCase());
      waitUntil(count(env.PLANNER_DB, name, path).catch(() => console.warn('Crawler count unavailable')));
    }
  }
  return next();
}

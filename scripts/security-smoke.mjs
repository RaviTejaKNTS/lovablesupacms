const baseUrl = process.env.SECURITY_BASE_URL || 'http://localhost:8787';
const token = process.env.SECURITY_BEARER_TOKEN || '';
const projectId = process.env.SECURITY_PROJECT_ID || '';
const articleId = process.env.SECURITY_ARTICLE_ID || '';

if (!token) {
  console.error('SECURITY_BEARER_TOKEN is required');
  process.exit(1);
}

const bannedKeys = new Set([
  'ciphertext',
  'iv',
  'auth_tag',
  'authTag',
  'connectionString',
  'proxyServiceRoleKey',
  'jwtAccessToken',
  '_postgresConnectionString',
]);

const bannedSubstrings = [
  'postgresql://',
  'postgres://',
  'service_role',
  'APP_SECRETS_ENCRYPTION_KEY',
];

async function api(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Expected JSON from ${path}, got: ${text.slice(0, 120)}`);
  }
  if (!response.ok) {
    throw new Error(`${path} failed (${response.status}): ${JSON.stringify(json)}`);
  }
  return json;
}

function scan(value, trail = 'root') {
  if (value === null || value === undefined) return;
  if (typeof value === 'string') {
    for (const banned of bannedSubstrings) {
      if (value.includes(banned)) {
        throw new Error(`Leaked sensitive substring "${banned}" at ${trail}`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => scan(entry, `${trail}[${index}]`));
    return;
  }
  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (bannedKeys.has(key)) {
        throw new Error(`Leaked sensitive key "${key}" at ${trail}.${key}`);
      }
      scan(entry, `${trail}.${key}`);
    }
  }
}

async function main() {
  const projects = await api('/api/app/projects');
  scan(projects, 'projects');

  if (projectId) {
    const list = await api('/api/content/articles/list', { projectId });
    scan(list, 'articles.list');

    const checks = await api('/api/content/capabilities/check', { projectId });
    scan(checks, 'capabilities');
  }

  if (projectId && articleId) {
    const article = await api('/api/content/articles/get', { projectId, id: articleId });
    scan(article, 'articles.get');
  }

  console.log('security smoke checks passed');
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

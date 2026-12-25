const express = require('express');
const axios = require('axios');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const path = require('path');

const KRATOS = 'http://kratos:4433';
const HYDRA = 'http://hydra:4444';
const HYDRA_ADMIN = 'http://hydra:4445';
const GATEWAY = 'http://oathkeeper:4455';
// Addresses as the browser sees them
const HYDRA_PUBLIC = 'http://localhost:4444';
const CALLBACK = 'http://localhost:3000/oauth/callback';
const CLIENT_ID = 'ui-service';

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/axios.min.js', express.static(path.join(__dirname, 'node_modules/axios/dist/axios.min.js')));

const cookie = { httpOnly: true, sameSite: 'lax', path: '/' }; // shortcut: no `secure`, because this runs on http://localhost; add it with HTTPS
const page = (name) => (req, res) => res.sendFile(path.join(__dirname, 'public', `${name}.html`));
const handle = (fn) => (req, res, next) => fn(req, res).catch(next);
const random = () => crypto.randomBytes(32).toString('base64url');

for (const name of ['login', 'registration', 'dashboard', 'error']) app.get(`/${name}`, page(name));
app.get('/health', (req, res) => res.json({ status: 'healthy' }));

// Who is signed in, according to Kratos. Null for nobody
async function session(req) {
  const value = req.cookies.ory_kratos_session;
  if (!value) return null;
  const { status, data } = await axios.get(`${KRATOS}/sessions/whoami`, {
    headers: { Cookie: `ory_kratos_session=${value}` },
    validateStatus: (code) => code === 200 || code === 401 || code === 403,
  });
  return status === 200 ? data : null;
}

app.get('/api/session', handle(async (req, res) => {
  const current = await session(req);
  if (!current) return res.status(401).json({ error: 'Not signed in' });
  res.json(current);
}));

// 1. Ask Hydra for an access token (authorization code flow with PKCE)
app.get('/oauth/start', (req, res) => {
  const state = random();
  const verifier = random();
  res.cookie('oauth', JSON.stringify({ state, verifier }), { ...cookie, maxAge: 5 * 60 * 1000 });
  res.redirect(`${HYDRA_PUBLIC}/oauth2/auth?${new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    scope: 'openid api',
    redirect_uri: CALLBACK,
    state,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  })}`);
});

// 2. Hydra asks who the person is: Kratos knows
app.get('/oauth/login', handle(async (req, res) => {
  const current = await session(req);
  if (!current) return res.redirect('/login');
  const { data } = await axios.put(
    `${HYDRA_ADMIN}/oauth2/auth/requests/login/accept`,
    { subject: current.identity.id },
    { params: { login_challenge: req.query.login_challenge } }
  );
  res.redirect(data.redirect_to);
}));

// 3. Hydra asks what the application may do. It is our own application, so nobody has to be asked
app.get('/oauth/consent', handle(async (req, res) => {
  const params = { consent_challenge: req.query.consent_challenge };
  const { data: request } = await axios.get(`${HYDRA_ADMIN}/oauth2/auth/requests/consent`, { params });
  const current = await session(req);
  if (request.client.client_id !== CLIENT_ID || current?.identity.id !== request.subject) return res.redirect('/error?error=access_denied');
  const { data } = await axios.put(`${HYDRA_ADMIN}/oauth2/auth/requests/consent/accept`, {
    grant_scope: request.requested_scope,
    session: { access_token: { email: current.identity.traits.email } },
  }, { params });
  res.redirect(data.redirect_to);
}));

// 4. Exchange the code for the token. The browser never sees it in a script
app.get('/oauth/callback', handle(async (req, res) => {
  const { state, verifier } = JSON.parse(req.cookies.oauth || '{}');
  res.clearCookie('oauth', cookie);
  if (!req.query.code || !state || req.query.state !== state) return res.redirect('/error?error=invalid_request');
  const { data } = await axios.post(`${HYDRA}/oauth2/token`, new URLSearchParams({
    grant_type: 'authorization_code',
    code: req.query.code,
    redirect_uri: CALLBACK,
    client_id: CLIENT_ID,
    client_secret: process.env.OAUTH_CLIENT_SECRET,
    code_verifier: verifier,
  }));
  res.cookie('access_token', data.access_token, { ...cookie, maxAge: data.expires_in * 1000 });
  res.redirect('/dashboard');
}));

// Calls the service through the gateway, and reports what each address answered
app.get('/api/access', handle(async (req, res) => {
  const token = req.cookies.access_token;
  if (!token) return res.status(401).json({ error: 'No access token' });
  // On a shared computer, the token of the previous person must not serve the next one
  const { sub } = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString() || '{}');
  if ((await session(req))?.identity.id !== sub) return res.status(401).json({ error: 'This token belongs to someone else' });
  const results = await Promise.all(['/api/user', '/api/finance', '/api/secret'].map(async (url) => {
    const { status, data } = await axios.get(GATEWAY + url, {
      headers: { Authorization: `Bearer ${token}` },
      validateStatus: () => true,
    });
    return { url, status, data };
  }));
  res.json(results);
}));

app.post('/api/logout', handle(async (req, res) => {
  const value = req.cookies.ory_kratos_session;
  // First, so that the browser forgets them even if Kratos does not answer
  for (const name of ['ory_kratos_session', 'access_token']) res.clearCookie(name, { path: '/' });
  if (value) {
    const headers = { Cookie: `ory_kratos_session=${value}` };
    const { status, data } = await axios.get(`${KRATOS}/self-service/logout/browser`, { headers, validateStatus: (code) => code < 500 });
    if (status === 200) {
      await axios.get(`${KRATOS}/self-service/logout`, { headers, params: { token: data.logout_token }, maxRedirects: 0, validateStatus: (code) => code < 400 });
    }
  }
  res.json({ success: true });
}));

app.use((err, req, res, next) => {
  console.error(req.path, err.message);
  if (req.path.startsWith('/api/')) return res.status(502).json({ error: 'A service behind this page did not answer' });
  res.redirect('/error?error=server_error');
});

app.listen(3000, () => console.log('UI service listening on port 3000'));

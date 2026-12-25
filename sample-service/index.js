const express = require('express');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const jwksClient = require('jwks-rsa');
const { newEnforcer } = require('casbin');
const PgAdapter = require('casbin-pg-adapter').default;
const vault = require('node-vault')({ endpoint: process.env.VAULT_ADDR, token: process.env.VAULT_TOKEN });

const ISSUER = 'http://localhost:4444/';
const keys = jwksClient({ jwksUri: 'http://hydra:4444/.well-known/jwks.json', cache: true, rateLimit: true });
let enforcer;

// The rules live in PostgreSQL. The first time, they come from policy.csv
async function initCasbin() {
  const db = new URL(process.env.DATABASE_URL);
  const adapter = await PgAdapter.newAdapter({
    host: db.hostname,
    port: Number(db.port) || 5432,
    user: db.username,
    password: db.password,
    database: db.pathname.slice(1),
  });
  enforcer = await newEnforcer('/app/config/casbin/model.conf', adapter);
  const rules = fs.readFileSync('/app/config/casbin/policy.csv', 'utf8').split('\n')
    .map((line) => line.split(',').map((part) => part.trim()))
    .filter(([type]) => type === 'p');
  if ((await enforcer.getPolicy()).length) return; // Never brings back a rule that somebody removed
  for (const [, ...rule] of rules) await enforcer.addPolicy(...rule);
}

// The gateway has already checked the token. It is checked again here, in case a request found another way in
const verifyToken = (req, res, next) => {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return res.status(401).json({ error: 'No token provided' });
  jwt.verify(
    token,
    (header, done) => keys.getSigningKey(header.kid, (err, key) => done(err, key?.getPublicKey())),
    { algorithms: ['RS256'], issuer: ISSUER },
    (err, claims) => {
      if (err || !claims.scp?.includes('api')) return res.status(401).json({ error: 'Invalid token' });
      req.user = claims;
      next();
    }
  );
};

const checkPermission = async (req, res, next) => {
  try {
    const roles = await enforcer.getRolesForUser(req.user.sub);
    req.roles = roles.length ? roles : ['user']; // Whoever has no role yet is a simple user
    const action = req.method === 'GET' ? 'read' : 'write';
    const checks = await Promise.all(req.roles.map((role) => enforcer.enforce(role, req.path, action)));
    if (!checks.includes(true)) return res.status(403).json({ error: 'Access denied' });
    next();
  } catch (err) {
    next(err);
  }
};

const app = express();
app.get('/health', (req, res) => res.json({ status: 'healthy' }));
const allowed = [verifyToken, checkPermission];
app.get('/api/user', allowed, (req, res) => res.json({ id: req.user.sub, email: req.user.ext?.email, roles: req.roles }));
app.get('/api/finance', allowed, (req, res) => res.json({ message: 'Finance access granted' }));
app.get('/api/secret', allowed, async (req, res, next) => {
  try {
    const secret = await vault.read('secret/data/myapp');
    res.json({ message: 'Read from Vault', keys: Object.keys(secret.data.data) });
  } catch (err) {
    next(err);
  }
});
app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(500).json({ error: 'Internal error' });
});

initCasbin().then(
  () => app.listen(8080, () => console.log('Sample service listening on port 8080')),
  (err) => { console.error('Could not load the rules:', err.message); process.exit(1); }
);

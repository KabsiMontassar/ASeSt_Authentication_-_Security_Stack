# SecureFlow

*ASeSt: Authentication & Security Stack*

Who are you, what may you do, and where are the secrets kept? Here, each question has its own service, and one access token carries the answer to the first from the gateway to the application.

![A user may read their profile, but the service refuses the finance and secret pages](docs/user.png)

The same person, once an administrator:

![The three pages are now allowed](docs/admin.png)

## How it works

1. **Ory Kratos** keeps the accounts, the passwords and the sessions.
2. **Ory Hydra** issues an access token to the person who signed in, with OAuth 2.0 (authorization code and PKCE). The token is a JWT, valid for 15 minutes, and the scripts of the page cannot read it.
3. **Ory Oathkeeper** is the gateway: without a valid token, nothing passes.
4. **The sample service** checks the token again, then asks **Casbin** whether the role may do this. The rules are in PostgreSQL. One of its pages reads a sample secret from **Vault**.

| | `/api/user` | `/api/finance` | `/api/secret` |
| --- | --- | --- | --- |
| `user` (everyone at first) | read | | |
| `finance` | read | read | |
| `admin` | read | read | read |

## Start it

You need Docker with Compose, and Bash. On Windows, use WSL.

```bash
git clone https://github.com/KabsiMontassar/ASeSt_Authentication_-_Security_Stack.git
cd ASeSt_Authentication_-_Security_Stack
cp .env.example .env
docker compose up -d --build
./init.sh
```

Open <http://localhost:3000> and create an account. To change someone's role:

```bash
./grant.sh someone@example.com admin
```

To follow the whole path, from sign-up to a refused request, in 11 checks:

```bash
./test.sh
```

If port 8080 is taken on your machine, change `SERVICE_PORT` in `.env`.

## Where to look

| File | What it decides |
| --- | --- |
| `config/kratos/` | Accounts and sessions |
| `config/hydra/hydra.yml` | Tokens |
| `config/oathkeeper/` | What the gateway lets through |
| `config/casbin/policy.csv` | The first rules. After that, they live in PostgreSQL |
| `ui-service/index.js` | The path of the token, step by step |
| `sample-service/index.js` | The second check, and the permissions |

## Before using it for real

This is a demonstration. Vault runs in development mode and forgets its secrets when it restarts. There is no HTTPS. No email is sent, so an address is not verified and a lost password cannot be reset. The values in `.env.example` are public: change them.

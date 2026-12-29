# Free demo on Oracle Cloud

Runs the full backend on one Oracle Cloud Always Free Arm server (12 GB). The
1 GB `VM.Standard.E2.1.Micro` server is too small for it. For demos only: do not put customer data here, and do not reuse
production secrets.

| Part | Where | Address |
|---|---|---|
| API, worker, scheduler, PostgreSQL, Redis | Oracle server (`docker-compose.oracle.yml`) | `demo-api.stratumai.app` |

The existing Hetzner staging and production deployments are not affected.

## Limits to know about

Checked 25 December 2026 against
[Oracle's Always Free page](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).

- The allowance is 2 OCPUs, 12 GB of memory and 200 GB of storage in total.
- It applies only in the account's home region, which you choose at sign-up.
- Creating a server can fail with "out of host capacity". Try another
  availability domain, or try again later.
- Oracle can reclaim servers it considers idle. Copy backups off the server.

## 1. Create the server

In the Oracle console, go to **Compute > Instances > Create instance**:

- Image: Ubuntu 24.04
- Shape: `VM.Standard.A1.Flex` with 2 OCPUs and 12 GB of memory
- Boot volume: 100 GB
- Add your SSH public key

Check that the console marks the shape as **Always Free-eligible**. Leave the
default network rules alone: the API is reached through Cloudflare Tunnel, so
only SSH (port 22) needs to be open.

## 2. Create the Cloudflare Tunnel

In the Cloudflare dashboard, create a tunnel named `stratum-demo` using
`cloudflared`, and copy its token. Add one public hostname:

- Hostname: `demo-api.stratumai.app`
- Service: `http://api:8000`

## 3. Start the backend

Connect with `ssh ubuntu@<server-ip>`, then:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
exit
```

Connect again so the group change applies:

```bash
git clone https://github.com/Ibrahim-Abedrabboh/Stratum-AI-Final-Updates-Dec-2025.git stratum
cd stratum
./scripts/deploy-oracle.sh init you@example.com
./scripts/deploy-oracle.sh tunnel
./scripts/deploy-oracle.sh deploy
```

Save a copy of `.env` in a password manager. Then check
`https://demo-api.stratumai.app/health`.

## 4. Frontend

`demo.stratumai.app` is now a static site with sample data that does not use this
backend. See [DEPLOY.md](../../../DEPLOY.md). To put a working frontend in front of
this server, use a different hostname with its own Wrangler config, and set that
address in `FRONTEND_URL` and `CORS_ORIGINS`.

## Day to day

```bash
./scripts/deploy-oracle.sh status
./scripts/deploy-oracle.sh logs api
./scripts/deploy-oracle.sh backup   # writes backups/demo-<time>.sql.gz
./scripts/deploy-oracle.sh update   # backs up, pulls, rebuilds, restarts
```

To use a different hostname, change `.env` on the server and the tunnel hostname
together.

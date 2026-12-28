# CollaborList

Shared lists that grow into projects when you need them. Built to be as quick as a paper grocery list for two people, and complete enough to run a team.

**Live at** [collaborlist.com](https://collaborlist.com)

## What it does

**A list stays simple until you need more.** Every list is either a *checklist* (big rows, one tap to tick) or *tasks* (dates, people, boards). Switch at any time.

- **Shopping** sorts itself by aisle, takes a pasted recipe line by line, and suggests your regulars
- **Type it the way you say it**: `Send invoice friday !high ~1h @maya #finance`, `Water plants every 3 days`
- **Views**: list, board, calendar, and a timeline with dependencies. Filter, group, sort, and save the result for everyone
- **Home and Plan my day**: what is due, what is late, and a day that fits your hours
- **Focus**: one task, a timer, and the time logged for you
- **Insights**: flow, open work, on-time rate, who finished what, when work happens. Print or export to CSV
- **Workload**: hours per person per week against their capacity
- **Goals** that follow the work, or a number you update
- **Automations**: "When something moves to review, assign Priya and add the checklist"
- **Templates**: groceries, chores, trips, moving house, parties, sprints, launches, onboarding, client projects
- **Custom fields** with column totals, for budgets and guest lists
- **Teams**: workspaces, roles, private lists, guests, invite links, comments with @mentions, activity, inbox
- **Live and offline**: changes show for everyone at once, and keep working without a connection
- **Installable** on phones, with push notifications, light and dark themes, and keyboard shortcuts (press `?`)

## Run it

```bash
git clone https://github.com/deandavis182/CollaborList.git
cd CollaborList
cp .env.example .env
docker compose up -d --build
```

Open http://localhost:3000 and create an account. The backend sets up the database itself.

### Try it with sample data

This adds a two-person household and a nine-person studio. It only touches accounts ending in `@demo.test`, and their password is public, so keep it off a live server.

```bash
docker compose exec backend node scripts/seed-demo.js
```

Sign in as `dean@demo.test` or `sam@demo.test` with `Demo1234`.

### Work on the code

```bash
docker compose up -d postgres
cd backend && npm install && DB_HOST=localhost DB_NAME=listapp DB_USER=listuser DB_PASSWORD=listpass JWT_SECRET=dev npm start
cd frontend && npm install && API_URL=http://localhost:3001 npm run dev
```

| Tests | Command |
|---|---|
| Backend, no database needed | `cd backend && npm test` |
| Backend against a real database | `cd backend && npm run test:integration` |
| Frontend | `cd frontend && npm test` |

The integration tests write to whichever database they are pointed at. Give them one of their own.

[CLAUDE.md](CLAUDE.md) explains how the code is organised, [MIGRATIONS.md](MIGRATIONS.md) how the database changes, and [SECURITY.md](SECURITY.md) how access works.

## Deployment to Production

### Quick Deploy with Automatic SSL (Recommended)

Deploy CollaborList with automatic HTTPS in under 5 minutes:

1. **Clone on your server:**
```bash
git clone https://github.com/deandavis182/CollaborList.git
cd CollaborList
```

2. **Configure environment:**
```bash
cp .env.production.example .env
nano .env  # Set DOMAIN, passwords, and email
```

3. **Deploy:**
```bash
./deploy-simple.sh
```

That's it! Your app will be live at `https://yourdomain.com` with automatic SSL certificates.

See [DEPLOYMENT.md](DEPLOYMENT.md) for detailed instructions and management commands.

## Setting Up Google OAuth

Optional. When it is configured, new accounts can only be created through Google; people with a password can still sign in with it.

### 1. Create a Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select existing

### 2. Configure OAuth Consent Screen

1. Navigate to "APIs & Services" > "OAuth consent screen"
2. Choose "External" for user type
3. Fill in required information:
   - App name: "CollaborList"
   - User support email: your email
   - Developer contact: your email
4. Add scopes: `email` and `profile`
5. Add test users if in development

### 3. Create OAuth 2.0 Credentials

1. Go to "APIs & Services" > "Credentials"
2. Click "Create Credentials" > "OAuth client ID"
3. Choose "Web application"
4. Add authorized JavaScript origins:
   - For local: `http://localhost:3000`
   - For production: `https://collaborlist.com`
5. Add authorized redirect URIs (not required for implicit flow)
6. Save and copy your Client ID

### 4. Configure Your Application

Add your Google Client ID to the **root `.env` file**:

```env
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
```

That's it! The Google Sign-In button will automatically work once you've set your Client ID in the root `.env` file. Docker Compose handles passing it to both frontend (at build time) and backend (at runtime). The implementation handles:
- Token verification
- User creation/linking
- Automatic login flow
- Account merging for existing email addresses

## Environment variables

One `.env` file in the project root. Start from `.env.example`, or `.env.production.example` for a server.

| Name | Needed | Purpose |
|---|---|---|
| `DOMAIN`, `ACME_EMAIL` | Production | Your address, and where Let's Encrypt sends notices |
| `DB_PASSWORD` | Production | Database password |
| `JWT_SECRET` | Yes | Signs sessions. 32 or more random characters. Changing it signs everyone out |
| `GOOGLE_CLIENT_ID` | No | Google sign-in |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | No | Push notifications. Create a pair with `npx web-push generate-vapid-keys` |

## Backup and Recovery

### Backup Database
```bash
docker exec listapp-db pg_dump -U listuser listapp > backup.sql
```

### Restore Database
```bash
docker exec -i listapp-db psql -U listuser listapp < backup.sql
```

## Monitoring

### View Logs
```bash
# All services
docker-compose logs -f

# Specific service
docker-compose logs -f backend
```

### Health Check
```bash
curl http://localhost:3001/api/health
```

## License

[MIT](LICENSE)

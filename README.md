# FinOps Budget Manager

Upload bank statements, see spending by category and set monthly budgets.
Built with Node.js, Express and SQLite.

## Run

Needs Node.js 24 or later.

    npm install
    npm start

Open http://127.0.0.1:8080/. Use `PORT=9000 npm start` for another port.

| Command | Purpose |
| --- | --- |
| `npm start` | Run the app |
| `npm run dev` | Run and restart on server changes |
| `npm run build` | Build the web interface into `dist/` |
| `npm run build:pages` | Build the browser-only version into `dist-pages/` |
| `npm test` | Run the tests |

## Run with Docker Compose

Needs Docker, or Podman with a compose provider. Node.js is not needed.

    docker compose up -d --build     # start (Podman: podman compose up -d --build)
    docker compose logs -f           # view logs
    docker compose down              # stop

nginx serves the built interface from `dist/` and forwards `/api` requests to the
app, which is not published directly. The image build creates `dist/` itself. The `Dockerfile` builds both images; nginx settings are in `nginx/default.conf`
(rebuild after changing them).

Open http://127.0.0.1:8080/. Use `FINOPS_PORT=9000 docker compose up -d` for another port.

The database is kept in the `finops-data` volume, so it survives restarts and
rebuilds. `docker compose down -v` deletes it. It is separate from the `data/`
folder used by `npm start`; to move between them, use Download backup and Restore
backup in Settings.

## Currency and dates

Amounts are shown in US dollars and ambiguous dates are read as month/day/year.
Both can be changed, in Settings and in the import preview.

## GitHub Pages (browser-only version)

Runs without Node, nginx or a database. Statements are read in the browser and data is
kept in that browser's storage, so each browser and device has its own copy. All Pages
sites under the same `github.io` account can read that storage.

To publish: push to `main`, then in the repository choose Settings, Pages, and set the
source to **GitHub Actions**. `.github/workflows/pages.yml` tests, builds and deploys.

To move data from the Docker version, use Download backup there and Restore backup here.
Never commit statements or backups.

## Use

1. Drop in a statement (CSV, Excel or PDF). The account name is read from the
   statement where possible; you can change it in the preview.
2. Check the preview totals against the statement, then import.
3. On the Dashboard, type a budget beside each category.
4. On Transactions, correct any wrong category. The app remembers it for that payee.

## Layout

| Path | Contents |
| --- | --- |
| `server/` | Express API, SQLite storage, file readers |
| `shared/` | Parsing, categorizing and totals, used by server and browser |
| `public/` | Web interface |
| `test/` | Tests |

## Privacy

Data is stored unencrypted in `data/finops.db` on this computer. The server only
accepts connections from this computer and has no login, so do not expose it to a
network. Use Settings to back up or delete your data.

## Limits

- PDF statements from credit unions that use the DCU layout are read per account
  (savings, checking). Loan activity and recap tables are left out.
- Other PDFs need a full date, including the year, on each transaction.
- Scanned (image-only) PDFs are not supported.
- PDF layouts differ between banks. CSV or Excel exports are the most reliable.
- Budgets are one monthly amount per category, shared by all accounts.

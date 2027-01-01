# Navo

**Is your Pi home?** Every ship is someone's real Pi, backing a Pi app. Find yours, and Navo tells you when it is home.

Navo shows Pi's Ecosystem Directory stakes as a live sea. Each ship is one real stake, read from Pi's public Mainnet ledger. The nearer a ship is to the harbour, the sooner its Pi unlocks. Navo never holds, moves or locks anyone's Pi.

## What works today

- The live sea: every stake at sea, new ones arriving seconds after they reach the ledger, no sign-in needed
- Homecomings: a ship sails in and docks at the moment its lock ends
- A harbour to explore: signposts open the ships that are home, the latest real arrivals and departures, and a lookout that sails you to any kind of ship
- The same ships as a plain list, for screen readers and phones without WebGL
- Find your ship: sign in with Pi to see your own stakes, past voyages and any Pi waiting to be collected
- Since you were last here: when you come back, your page says what changed. A ship came home, the next one is six days closer, two more captains docked at your island
- Islands: twelve real Pi apps, each with its own page. A captain docks a ship at the app they say it backs, and the island grows with the number of captains, never with Pi. The ledger does not say which app a stake backed, so it is always shown as the captain's choice
- Fly a flag: pay once in Pi for a signal flag, one for each letter, and everyone at sea sees it on your ship. It is only for show. This has been tested against a stand-in for Pi's payment service, not with a real payment yet

## Run it

Needs Node 24 or newer and Docker.

```
npm install
docker run -d --name navo-db -e POSTGRES_USER=navo -e POSTGRES_PASSWORD=navo -e POSTGRES_DB=navo \
  -p 127.0.0.1:5433:5432 -v navo-db:/var/lib/postgresql/data postgres:16-alpine
cp .env.example .env
npm run build
npm start
```

Open http://localhost:8787. The first start reads the whole ledger, about 77,000 stakes, which takes 5 to 10 minutes. After that it only reads what is new.

To work on the app with live reload, run `npm run dev:server` and `npm run dev:web` side by side and open http://localhost:5173.

Tests use their own databases:

```
docker exec navo-db createdb -U navo navo_test
docker exec navo-db createdb -U navo navo_test_payments
docker exec navo-db createdb -U navo navo_test_islands
npm test
```

## Put it online

The app needs a host that never sleeps, because it reads the ledger all day, and a PostgreSQL database. On [Railway](https://railway.com):

1. New project, add PostgreSQL, then add a service from this GitHub repo. Railway finds the `Dockerfile` by itself.
2. Give the service these variables:

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
   | `RAILWAY_DEPLOYMENT_OVERLAP_SECONDS` | `10` |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `15` |
   | `PI_VALIDATION_KEY` | what Pi gives you when you verify the address (later) |
   | `CONTACT_EMAIL` | an address shown on the privacy page, `/privacy`, for people who want to ask about their data |
   | `PI_NETWORK_API_KEY` | your app's API key, for selling flags (later). Without it the shop stays closed |
   | `PI_TESTNET` | `true` while the app takes Test Pi |
   | `FLAG_PRICE` | what a flag costs, in Pi. `1` if left out |

3. In the service settings, set the healthcheck path to `/api/health`, keep it at one replica with Serverless off, and generate a domain.

## How it fits together

```
Pi ledger -> reader -> PostgreSQL -> API and live updates -> app
```

- `server/reader.ts` asks the ledger for new stakes every 5 seconds. Every 6 hours it walks the whole ledger to find stakes that have been collected, because those vanish without notice.
- `server/fleet.ts` turns a stored stake into what the public may see. Wallet addresses and ledger ids never leave the server; each ship gets a random id of its own.
- `server/captains.ts` proves which ships are whose. The server asks Pi which wallets belong to a sign-in; it never trusts an address sent by the phone. A claimed ship shows only its class and month in public, under a new id.
- `server/purchases.ts` sells flags. It asks Pi what each payment really is, hands the flag over only after Pi has completed the payment, and finishes payments whose phone went quiet.
- `shared/islands.ts` is the list of islands, and `server/islands.ts` keeps who docked where. Apps that people ask for, and mistakes they report, wait in the `notes` table.
- `shared/world.ts` is the map: how time until home becomes distance from the harbour.
- `web/src/sea/engine.ts` draws the sea with PixiJS.

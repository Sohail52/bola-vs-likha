# Usage dashboard in Grafana

The app saves one row for each Sarvam call in the Neon table `bvl_usage`: the step, a daily visitor code, the amount used and the estimated ₹ cost. Grafana reads that table. It takes about ten minutes to set up.

**Keep the database password in Grafana and Neon only.** Never put it in chat, in this repo or in Vercel.

## 1. Make a read-only login in Neon

1. Open your project in the [Neon console](https://console.neon.tech) and choose **SQL Editor**. Pick the same branch and database the app uses.
2. Paste [`reader.sql`](reader.sql). Replace `PUT_A_LONG_PASSWORD_HERE` with a new long password (12 or more letters, numbers and symbols), then run it.
3. Choose **Connect**, turn **Connection pooling** off, and copy the host. It looks like `ep-….neon.tech`. Note the database name too.

This login can read the usage table and nothing else.

## 2. Connect Grafana

1. Create a free account at [grafana.com](https://grafana.com/pricing/). It needs no card.
2. In Grafana, open **Connections → Add new connection**, search for **PostgreSQL** and add it as a data source.
3. Fill in:
   - **Host URL:** the Neon host, then `:5432`
   - **Database name:** the name from Neon
   - **Username:** `grafana_reader`
   - **Password:** the one you made in step 1
   - **TLS/SSL Mode:** `require`
4. Choose **Save & test**.

## 3. Add the dashboard

1. Download [`grafana-dashboard.json`](grafana-dashboard.json).
2. In Grafana, open **Dashboards → New → Import** and upload it.
3. Pick your PostgreSQL connection and choose **Import**.

The charts stay empty until someone uses the app after this version goes live. Keep the dashboard private.

## Reading the numbers

- Costs are estimates from [Sarvam's pay as you go prices](https://docs.sarvam.ai/api/getting-started/pricing.md) on 28 December 2026, without GST. If prices change, edit them in `lib/usage.js`. Your Sarvam bill is the exact figure.
- A call that fails or times out is not saved, even if Sarvam charged for it.
- Speech length is timed by the browser. If it is missing, 30 seconds is assumed.
- A visitor's code changes every day at 5:30 AM Indian time, so it cannot follow a person from one day to the next. People on the same network can share a code.
- Rows are deleted after about 90 days.
- Automatic refresh is off, so an open dashboard does not keep the Neon database awake.

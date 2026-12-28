-- Run once in the Neon SQL Editor, on the database the app uses.
-- Put your own long password in the line marked below. Do not save it in this file or in the repo.
CREATE TABLE IF NOT EXISTS bvl_usage (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  step text NOT NULL, product text NOT NULL, visitor text NOT NULL,
  amount numeric NOT NULL, unit text NOT NULL,
  tokens_in integer, tokens_cached integer, tokens_out integer,
  cost_inr numeric NOT NULL);

CREATE ROLE grafana_reader WITH LOGIN PASSWORD 'PUT_A_LONG_PASSWORD_HERE'; -- change this
ALTER ROLE grafana_reader SET default_transaction_read_only = on;
ALTER ROLE grafana_reader SET statement_timeout = '15s';
GRANT USAGE ON SCHEMA public TO grafana_reader;
GRANT SELECT ON bvl_usage TO grafana_reader; -- this one table and nothing else

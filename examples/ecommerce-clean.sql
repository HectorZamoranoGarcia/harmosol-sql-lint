-- Clean, LLM-friendly PostgreSQL schema (synthetic, no real data)
CREATE TABLE customers (
  customer_id BIGINT PRIMARY KEY,
  company_name TEXT NOT NULL,
  country_code CHAR(2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE invoices (
  invoice_id BIGINT PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customers(customer_id),
  status TEXT NOT NULL CHECK (status IN ('draft', 'issued', 'paid', 'cancelled')),
  net_amount_cents BIGINT NOT NULL CHECK (net_amount_cents >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'EUR',
  issued_at TIMESTAMPTZ NOT NULL
);

-- Example schema with common Text-to-SQL ambiguity traps (synthetic, no real data)
CREATE TABLE t1 (
  id INT,
  c1 VARCHAR(120),
  c2 VARCHAR(40),
  dt VARCHAR(30),
  amt FLOAT,
  st INT
);

CREATE TABLE orders_tmp (
  id INT,
  u_id INT,
  total FLOAT,
  created VARCHAR(32),
  flag INT
);

CREATE TABLE IF NOT EXISTS restaurants(id text PRIMARY KEY, city text NOT NULL, data jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS restaurant_city ON restaurants(city);
CREATE TABLE IF NOT EXISTS dishes(id text PRIMARY KEY, restaurant_id text REFERENCES restaurants NOT NULL, data jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS menu ON dishes(restaurant_id);
CREATE TABLE IF NOT EXISTS users(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE, password_hash text,
 profile jsonb NOT NULL, revision integer NOT NULL DEFAULT 0,
 basket jsonb NOT NULL DEFAULT '{"items":{},"constraints":{}}',
 pending jsonb
);
CREATE TABLE IF NOT EXISTS sessions(digest text PRIMARY KEY, owner uuid REFERENCES users NOT NULL, expires timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS operations(owner uuid REFERENCES users, key text, payload jsonb NOT NULL, result jsonb NOT NULL, PRIMARY KEY(owner,key));
CREATE TABLE IF NOT EXISTS orders(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner uuid REFERENCES users NOT NULL,
 digest text UNIQUE NOT NULL, snapshot jsonb NOT NULL,
 status text NOT NULL DEFAULT 'PLACED', placed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS history ON orders(owner,placed_at);
CREATE TABLE IF NOT EXISTS events(order_id uuid REFERENCES orders, status text, at timestamptz DEFAULT clock_timestamp(), PRIMARY KEY(order_id,status));
CREATE TABLE IF NOT EXISTS chat_turns(owner uuid REFERENCES users, id uuid, PRIMARY KEY(owner,id));

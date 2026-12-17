CREATE TABLE IF NOT EXISTS public."pengguna_password" (
  "pengguna_id" uuid PRIMARY KEY REFERENCES public."pengguna"("id") ON DELETE CASCADE,
  "ciphertext" text NOT NULL,
  "iv" varchar(24) NOT NULL,
  "auth_tag" varchar(24) NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public."pengguna_password" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."pengguna_password" FROM anon, authenticated;
GRANT ALL ON TABLE public."pengguna_password" TO service_role;

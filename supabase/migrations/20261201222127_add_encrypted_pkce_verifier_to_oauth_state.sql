alter table public.integration_oauth_states
  add column if not exists encrypted_code_verifier text,
  add column if not exists code_verifier_iv text,
  add constraint integration_oauth_pkce_pair_check
    check ((encrypted_code_verifier is null) = (code_verifier_iv is null));

comment on column public.integration_oauth_states.encrypted_code_verifier is
  'Optional AES-GCM ciphertext for PKCE verifier; never plaintext.';

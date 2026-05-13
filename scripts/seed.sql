-- Seed para desenvolvimento
INSERT INTO tenants (id, name, api_key)
VALUES ('tenant_default', 'Default', 'dev-key')
ON CONFLICT (id) DO NOTHING;

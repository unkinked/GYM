-- Entrar con usuario y contraseña (se guarda sólo el hash scrypt, en users.password_hash).
ALTER TABLE users ADD COLUMN username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_username ON users(username);
CREATE TABLE IF NOT EXISTS login_failures (username TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_login_failures ON login_failures(username, at);

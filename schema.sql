-- MariaDB schema for Ujang-MuZiks Shared Playlists
CREATE DATABASE IF NOT EXISTS ujang_playlists
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE ujang_playlists;

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  google_sub VARCHAR(64) NOT NULL UNIQUE,
  email VARCHAR(255) NULL,
  name VARCHAR(255) NOT NULL,
  avatar_url TEXT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS playlists (
  id CHAR(36) NOT NULL PRIMARY KEY,
  owner_id CHAR(36) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  share_code VARCHAR(16) NOT NULL UNIQUE,
  is_public TINYINT(1) NOT NULL DEFAULT 0,
  allow_collab TINYINT(1) NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  CONSTRAINT fk_playlists_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_playlists_owner (owner_id),
  INDEX idx_playlists_share_code (share_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS playlist_members (
  playlist_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  role ENUM('viewer', 'editor') NOT NULL DEFAULT 'viewer',
  joined_at BIGINT NOT NULL,
  PRIMARY KEY (playlist_id, user_id),
  CONSTRAINT fk_members_playlist FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
  CONSTRAINT fk_members_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_members_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS playlist_tracks (
  id CHAR(36) NOT NULL PRIMARY KEY,
  playlist_id CHAR(36) NOT NULL,
  video_id VARCHAR(32) NOT NULL,
  title VARCHAR(512) NOT NULL,
  artist VARCHAR(512) NOT NULL DEFAULT '',
  album VARCHAR(512) NULL,
  thumbnail_url TEXT NULL,
  duration_sec INT NULL,
  position INT NOT NULL,
  added_by CHAR(36) NULL,
  added_at BIGINT NOT NULL,
  CONSTRAINT fk_tracks_playlist FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
  CONSTRAINT fk_tracks_added_by FOREIGN KEY (added_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_tracks_playlist_pos (playlist_id, position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

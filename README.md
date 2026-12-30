# Ujang-MuZiks Backend

Backend API (Node.js + Express + MariaDB) untuk sharing dan kolaborasi playlist antara app Desktop & Mobile dengan login Google OAuth2.

## 1. Import Schema ke MariaDB (di VPS)

```bash
docker exec -i <nama_container_mariadb> mariadb -u root -p < schema.sql
```

## 2. Jalankan Langsung Pakai Node.js (Tanpa Docker)

Pastikan Node.js >= 20 terinstall di VPS, lalu:

```bash
npm install --omit=dev
cp .env.example .env
nano .env   # isi DB_HOST=127.0.0.1, DB_USER, DB_PASSWORD, JWT_SECRET, GOOGLE_CLIENT_IDS
```

Test jalanin dulu:

```bash
npm start
```

Cek di terminal lain:

```bash
curl http://127.0.0.1:3000/health
```

## 3. Biar Jalan Terus di Background (PM2)

```bash
npm install -g pm2
pm2 start src/index.js --name ujang-backend
pm2 save
pm2 startup
```

## Endpoints

- `GET /health` — cek status server & koneksi MariaDB
- `POST /auth/google` — body `{ "id_token": "..." }` → return `{ token, user }`
- `GET /auth/me` — profil user (Bearer token)
- `GET /playlists` — daftar playlist milik user / yang diikuti
- `POST /playlists` — buat playlist baru (`{ title, description, is_public, allow_collab, tracks }`)
- `GET /playlists/share/:code` — lihat playlist via `share_code`
- `POST /playlists/share/:code/join` — gabung ke playlist via `share_code`
- `GET /playlists/:id` — detail + tracks playlist
- `PATCH /playlists/:id` — update setting playlist (owner only)
- `DELETE /playlists/:id` — hapus playlist (owner only)
- `POST /playlists/:id/tracks` — tambah 1 atau banyak lagu (owner / editor)
- `DELETE /playlists/:id/tracks/:trackId` — hapus lagu (owner / editor)

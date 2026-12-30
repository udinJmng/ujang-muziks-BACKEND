import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { authRouter } from './auth.js';
import { pingDb } from './db.js';
import { playlistsRouter } from './routes/playlists.js';

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/health', async (_req, res) => {
  try {
    await pingDb();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'DB error' });
  }
});

app.use('/auth', authRouter);
app.use('/playlists', playlistsRouter);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(port, () => {
  console.log(`ujang-muziks-backend listening on :${port}`);
});

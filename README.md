# vapi-api — paid x402 API untuk listing vAPI Call

API berbayar per panggilan (x402, USDC di Base) untuk tugas Earn
"List your API on vAPI". Jalur produksi: **Express** `server.mjs`
(Express 5 + `@x402/express` 2.34.0, port 4021). `server.py` (FastAPI)
adalah kembaran lama, tidak dipakai untuk listing.

## Endpoint

| Route | Harga | Isi | Biaya kita |
|---|---|---|---|
| `GET /price/:symbol` | $0.005 | Harga spot USD (CoinGecko), mis. `/price/bitcoin` | gratis |
| `POST /ai/text` | $0.01 | AI teks `venice/claude-haiku-5-5`, body `{prompt}` | ~$0.000037 |
| `POST /ai/image` | $0.05 | AI gambar `venice/z-image-turbo`, body `{prompt}` | $0.01 |

Gratis: `GET /` (daftar endpoint + info pembayaran), `GET /health`,
`GET /openapi.json` (OpenAPI 3.1, membantu `vapi check` dan probe listing).

Model teks diganti ke `venice/claude-haiku-5-5` pada 14 Des 2026
(teruji 13 Des: 110 token, $0.0000366, ~1,3 dtk; ~4x lebih murah dan
~3x lebih cepat dari `0g/0gm-1.0`). Ganti via env `TEXT_MODEL`.
Katalog Router tidak punya model pembuat video — tidak ada endpoint video.

## Konfigurasi (environment saja, tanpa rahasia di kode)

| Env | Default | Keterangan |
|---|---|---|
| `NETWORK` | `eip155:84532` | Base Sepolia (aman). Listing mainnet: `eip155:8453` |
| `FACILITATOR` | `x402` | `x402` \| `payai` \| `cdp` (lihat bawah) |
| `FACILITATOR_URL` | — | Override URL fasilitator, mengalahkan `FACILITATOR` |
| `PAY_TO` | `0xb17a3CF0db9818e4E6C67da95AFcc643B5BC2352` | Payout wallet |
| `ROUTER_API_KEY` | — | Kunci Router khusus produksi untuk `/ai/*`. Tanpa ini, fallback helper Muse lokal (hanya jalan di mesin pemilik) |
| `CDP_API_KEY_ID` / `CDP_API_KEY_SECRET` | — | Hanya bila `FACILITATOR=cdp` |
| `TEXT_MODEL` / `IMAGE_MODEL` | haiku / z-image-turbo | Override model |
| `PORT` | `4021` | |

Contoh siap salin: `.env.example`.

## Fasilitator mainnet (riset 14 Des 2026)

- **PayAI — rekomendasi utama.** `FACILITATOR=payai` →
  `https://facilitator.payai.network`. Tanpa API key untuk memulai,
  1.000 kredit gratis; `/supported` terverifikasi langsung 14 Des 2026
  memuat `exact` di `eip155:8453` (x402 v2). Setelah kredit habis,
  kredit dibeli via x402 (kira-kira $0.002 per settlement Base).
  Sumber: docs.payai.network/x402/quickstart, docs.x402.org/dev-tools/facilitators.
- **Coinbase CDP — alternatif resmi.** `FACILITATOR=cdp` →
  `https://api.cdp.coinbase.com/platform/v2/x402`, auth JWT dari
  `CDP_API_KEY_ID` + `CDP_API_KEY_SECRET`. Gratis 1.000 transaksi
  onchain/bulan, lalu $0.001/transaksi; verifikasi selalu gratis;
  ada screening OFAC/KYT. Jalur kode sudah disiapkan (dynamic import),
  tetapi butuh paket tambahan persis: `pnpm add @coinbase/cdp-sdk`.
  Kunci dibuat di portal.cdp.coinbase.com dan dimasukkan hanya ke
  secret store hosting / halaman aman, tidak pernah ke chat.
  Sumber: docs.cdp.coinbase.com/x402/seller/facilitator.
- **x402.org** (`FACILITATOR=x402`) hanya testnet; server menolak
  kombinasi mainnet + x402.org saat boot.
- **Self-hosted** mungkin (fasilitator dari repo x402) tetapi butuh
  wallet gas Base yang selalu terisi dan dirawat sendiri — tidak
  direkomendasikan untuk volume awal.

Uji lokal konfigurasi mainnet 14 Des 2026 (`NETWORK=eip155:8453
FACILITATOR=payai`, tanpa pembayaran): `/health` 200, `/` dan
`/openapi.json` 200, ketiga endpoint berbayar menjawab 402 dengan
amount benar (5000 = $0.005), aset USDC Base
`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, payTo benar.

## Hosting (riset 14 Des 2026)

vAPI memeriksa ulang listing tiap jam; 3x gagal berturut-turut
menangguhkan discovery. Jadi hosting harus always-on.

- **Fly.io — rekomendasi utama.** Mesin terkecil shared-cpu-1x 256 MB
  ~$2.19/bulan (region termurah; region lain sedikit lebih mahal),
  tanpa biaya platform, secret env bawaan, cocok Express via
  `Dockerfile` + `fly.toml` yang sudah disiapkan (auto-stop dimatikan,
  `min_machines_running = 1`). Perlu akun Fly + kartu.
- Render: Starter $7/bulan (512 MB, always-on). Tier gratis tidur
  setelah 15 menit — tidak cocok untuk recheck hourly.
- Railway: Hobby $5/bulan termasuk kredit usage; always-on.
- Cloudflare Workers: tidak cocok tanpa menulis ulang (bukan Node/Express).
- Tunnel dari mesin Muse ini (cloudflared/ngrok): tidak terpasang,
  dan uptime mesin ini tidak terjamin untuk recheck hourly — hanya
  untuk uji probe sesaat, bukan listing.

## Checklist listing vAPI Call

1. [ ] Buat akun Fly.io (pengguna), pasang `flyctl`, login.
2. [ ] Buat Router key khusus produksi di
       https://api.vapinetwork.ai/router/keys (funding: Router balance).
       Jangan pakai key yang sama dengan konektor Muse.
3. [ ] Dari folder ini: `fly launch --no-deploy` (sesuaikan nama app di
       `fly.toml` bila bentrok), lalu
       `fly secrets set ROUTER_API_KEY=<tempel di terminal sendiri>`.
4. [ ] `fly deploy`, lalu verifikasi:
       `curl https://<app>.fly.dev/health` → 200;
       `curl -i https://<app>.fly.dev/price/bitcoin` → 402, network
       `eip155:8453`, payTo `0xb17a…2352`.
5. [ ] `vapi check https://<app>.fly.dev` (gratis, tanpa pembayaran) —
       perbaiki temuan sampai lulus.
6. [ ] Publish: konsol https://api.vapinetwork.ai/call/my-apis/new
       atau `vapi publish https://<app>.fly.dev`, pilih 3 endpoint.
7. [ ] Tanda tangan bukti payout wallet: wallet `0xb17a…2352`
       menandatangani nonce dari vAPI (pengguna, di wallet sendiri).
       Pastikan `payTo` live sama persis dengan wallet yang menandatangani.
8. [ ] Aktivasi listing (probe ulang otomatis harus lulus).
9. [ ] Verifikasi live di Discover (tab New; verifikasi operator
       terpisah dan opsional), lalu cek tugas Earn "List your API on
       vAPI" tercentang.
10. [ ] Jaga mesin tetap hidup (recheck hourly) dan saldo Router key
        terisi; pantau kredit fasilitator PayAI.

Catatan: vAPI Call tidak mengambil fee; pembayaran USDC masuk langsung
ke payout wallet. Harga final saat ini $0.005 / $0.01 / $0.05 —
ubah di `ROUTES` di `server.mjs` sebelum publish bila pengguna mau.

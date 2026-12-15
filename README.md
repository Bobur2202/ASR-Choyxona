# ASR Choyxonasi — Bron + Pre-order + QR zakaz + Admin

O'zbekistondagi **ASR Choyxonasi** uchun yagona backend va ma'lumotlar bazasi ustida ishlaydigan Web sayt, Telegram Mini-App, Telegram Bot va Admin/Xodimlar ekotizimi.

## Loyiha strukturasi

```text
asr-choyxonasi/
├── apps/
│   ├── api/                 # FastAPI + SQLAlchemy 2 async + Alembic + ARQ + Aiogram 3
│   └── web/                 # Next.js 15 (App Router, TS strict) + Tailwind v4 + shadcn/ui + next-intl (uz/ru/en)
├── packages/
│   ├── ui/                  # Umumiy React UI komponentlar (@asr/ui, shadcn/ui)
│   └── shared/              # FastAPI OpenAPI sxemasidan generatsiya qilingan TS tiplar va konstantalar (@asr/shared)
├── GEMINI.md                # Loyiha qoidalari va ASR Choyxonasi biznes konteksti
├── .github/workflows/       # GitHub Actions CI (lint, typecheck, test, build)
├── docker-compose.yml       # PostgreSQL 16, Redis 7, MinIO, API, Web
├── .env.example             # Barcha muhit o'zgaruvchilari izohlar bilan
└── Makefile                 # dev, test, lint, migrate, seed, gen-types
```

## Texnologiyalar va qoidalar

- **Backend:** FastAPI, SQLAlchemy 2 (async), Alembic, PostgreSQL 16, Redis, ARQ, Aiogram 3, `pydantic-settings`, `structlog`, `slowapi` (Redis rate limit).
- **Frontend:** Next.js 15 (App Router, TS strict), Tailwind CSS v4, `shadcn/ui` (`@asr/ui`), Framer Motion, TanStack Query, `next-intl` (`uz`, `ru`, `en` — tarjima topilmasa avtomatik `uz` ga qaytadi).
- **Vaqt va pul:** DB da barcha sanalar `UTC`, biznes mantiq `Asia/Tashkent`; pul qiymatlari butun son (`tiyin`), `float` ishlatilmaydi (`@asr/shared` `formatUzsFromTiyin`).
- **Xato formati:** Barcha API xatolari yagona `{code, message, details}` ko'rinishida qaytadi.
- **Konfiguratsiya:** Brend nomi, ranglar, ish vaqti (`07:00-23:00`), depozit siyosati (`0%`) va to'lov usullari DB dagi `venue_settings` jadvalida saqlanadi.

## Lokal ishga tushirish (bosqichma-bosqich)

### 1. Muhit o'zgaruvchilarini sozlash

```bash
cp .env.example .env
```

`.env` faylida kamida `SECRET_KEY`, `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD` hamda kerak bo'lganda `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_ID`, `SENTRY_DSN` qiymatlarini moslang.

### 2. Docker Compose orqali ishga tushirish (tavsiya etilgan)

```bash
# Barcha servislarni build qilib ishga tushirish (postgres, redis, minio, api, web)
docker compose up -d --build

# Ma'lumotlar bazasi migratsiyalarini qo'llash
docker compose exec api alembic upgrade head

# Boshlang'ich choyxona ma'lumotlarini (asr_seed.json) yuklash
docker compose exec api python -m seeds.seed
```

Servislar manzillari:
- Web (`(public)`): `http://localhost:3000/uz` (yoki `/ru`, `/en`)
- Telegram Mini-App (`(tma)`): `http://localhost:3000/uz/tma`
- Admin panel (`(admin)`): `http://localhost:3000/uz/admin`
- Xodimlar paneli (`(staff)`): `http://localhost:3000/uz/staff`
- FastAPI Swagger UI: `http://localhost:8000/docs`
- API Health Check: `http://localhost:8000/api/v1/health`
- MinIO Console: `http://localhost:9001`

### 3. Bare-metal (Docker'siz / faqat DB Docker'da) lokal rivojlantirish

1. Infratuzilma servislarini yoqing (`postgres`, `redis`, `minio`):
   ```bash
   docker compose up -d postgres redis minio
   ```
2. Backend muhitini o'rnating:
   ```bash
   cd apps/api
   python -m venv .venv
   # Linux/macOS: source .venv/bin/activate
   # Windows PowerShell: .\.venv\Scripts\Activate.ps1
   pip install -e ".[dev]"
   cd ../..
   ```
3. Frontend paketlarini o'rnating:
   ```bash
   npm install
   ```
4. Migratsiya, seed va OpenAPI tiplarini generatsiya qiling:
   ```bash
   make migrate
   make seed
   make gen-types
   ```
5. Backend va Frontend serverlarni ishga tushiring:
   ```bash
   make dev
   ```

## Test, lint va build buyruqlari

```bash
make test       # FastAPI pytest + Web vitest
make lint       # ruff + eslint
make typecheck  # mypy + tsc --noEmit
make build      # packages/shared + apps/web production build
```

## Eski Google Sites saytidan ko'chirish xaritasi (Redirects)

`apps/web/next.config.ts` ichida `301 permanent` yo'naltirishlar sozlangan:

| Eski Google Sites URL | Yangi URL | Izoh |
|---|---|---|
| `/asosiy` | `/uz` | Bosh sahifa |
| `/menu` | `/uz/menyu` | Menyu (JSON-LD va print stylesheet bilan) |
| `/xonalar-va-banket-zal` | `/uz/joylar` | Xonalar, so'rilar va banket zali |
| `/avtoturargoxlar` | `/uz/parkovka` | Pullik (40) va bepul (15 + 30) avtoturargohlar |

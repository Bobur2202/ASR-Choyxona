.PHONY: help up down logs dev dev-api dev-web test test-api test-web lint typecheck build migrate seed gen-types

PYTHON ?= python3
VENV_BIN := apps/api/.venv/bin
ifeq ($(OS),Windows_NT)
	PYTHON := python
	VENV_BIN := apps/api/.venv/Scripts
endif

API_PYTHON := $(VENV_BIN)/python
API_ALEMBIC := $(VENV_BIN)/alembic
API_PYTEST := $(VENV_BIN)/pytest
API_RUFF := $(VENV_BIN)/ruff
API_MYPY := $(VENV_BIN)/mypy

help: ## Barcha buyruqlar ro'yxatini ko'rsatish
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-14s %s\n", $$1, $$2}'

up: ## Docker servislarini (postgres, redis, minio, api, web) ishga tushirish
	docker compose up -d --build

down: ## Docker servislarini to'xtatish
	docker compose down

logs: ## Docker loglarini kuzatish
	docker compose logs -f

dev: ## API va Web ni lokal dev rejimida parallel ishga tushirish
	@$(MAKE) -j2 dev-api dev-web

dev-api: ## FastAPI serverni reload bilan ishga tushirish
	cd apps/api && $(CURDIR)/$(API_PYTHON) -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

dev-web: ## Next.js 15 dev serverni ishga tushirish
	npm --workspace=@asr/web run dev

migrate: ## Alembic migratsiyalarini qo'llash (head gacha)
	cd apps/api && $(CURDIR)/$(API_ALEMBIC) upgrade head

seed: ## asr_seed.json ma'lumotlarini DB ga yuklash (idempotent)
	cd apps/api && $(CURDIR)/$(API_PYTHON) -m seeds.seed

gen-types: ## FastAPI OpenAPI sxemasidan packages/shared TS tiplarini generatsiya qilish
	cd apps/api && $(CURDIR)/$(API_PYTHON) -m scripts.export_openapi ../../packages/shared/openapi.json
	npm --workspace=@asr/shared run gen:types

test: test-api test-web ## Barcha backend, shared va frontend testlarini ishga tushirish

test-api: ## FastAPI testlarini ishga tushirish
	cd apps/api && $(CURDIR)/$(API_PYTEST)

test-web: ## Shared va Web testlarini ishga tushirish
	npm run test

lint: ## API (ruff) va Web (eslint) linterlarini tekshirish
	cd apps/api && $(CURDIR)/$(API_RUFF) check .
	npm run lint

typecheck: ## API (mypy) va Shared/UI/Web (tsc) tiplarini tekshirish
	cd apps/api && $(CURDIR)/$(API_MYPY) app seeds scripts
	npm run typecheck

build: ## Shared, UI va Web production build
	npm run build

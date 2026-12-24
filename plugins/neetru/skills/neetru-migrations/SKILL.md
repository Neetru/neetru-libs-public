---
name: neetru-migrations
description: Use when an AI (Claude) building a Neetru product takes a DB schema change to PRODUCTION on its per-product database via `neetru db apply` / `neetru db migrations *` on a VM engine — and hits a migration failing `type "x" already exists` (already-applied/redundant hash, "ME1"), a destructive migration that pauses demanding `migrations confirm --mfa-token` (or an active `neetru auth mfa-session`), or needs to see WHERE/WHY a migration stopped. Covers the additive-vs-destructive gate do `@neetru/db-classifier`, ME1 + DDL idempotente, `db migrations show/resolve` e migração stale `applied`→`pending` em VM recriada — SEM reescrever o schema caçando um bug que é do motor do Core.
---

# neetru-migrations — schema do produto → produção, sem retrabalho

> `neetru` (skill) lista a mecânica de `db apply`/`confirm`. Esta é o **caminho prod-safe + armadilhas**. Confirme versões: `neetru db --help` (`migrations show/resolve` exigem CLI ≥ 2.12.15).

## Pipeline prod-safe
1. `neetru db apply --dry-run` → lê o relatório do **`@neetru/db-classifier`** (`additive` vs `destructive`).
2. **Aditiva** → aplica. **Destrutiva** → o pipeline **PAUSA** e exige `neetru db migrations confirm <id> --mfa-token=<TOTP>` (ou uma sessão ativa de `neetru auth mfa-session`; desde a auditoria de UX 2026-09 a flag canônica é `--mfa-token` e `--mfa` ficou só como alias oculto; não tem como pular; DROP/ALTER COLUMN/TRUNCATE são detectados automaticamente).
3. Em VM, quem aplica é o agente da VM, a pedido do Core (a versão do agente importa: `neetru-release-gates`).

## 🔴 ME1 — migração REDUNDANTE `type "…" already exists`
Acontece quando uma migração tem o **mesmo hash** de uma já `applied` (re-aplica schema idêntico). O motor de migração do Core **já pula hash já-aplicado** como no-op (dedup por hash "ME1", campo `redundantOfMigrationId`) — **não é bug do teu schema nem melhoria pendente**.
- **NÃO reescreva `schema.ts` caçando isso.** E — igualmente importante — **NÃO reescreva o schema inteiro dentro de um `CREATE TABLE IF NOT EXISTS`**: isso é no-op silencioso em tabelas que já existem no Postgres (não adiciona colunas novas). Foi exatamente o retrabalho do incidente do pdv.
- **Quando o dedup automático NÃO cobre:** se o `drizzle-kit` re-gerou o arquivo com diferença cosmética (hash novo mas DDL semanticamente idêntico), o dedup por hash não o reconhece como redundante. Nesse caso, use `neetru db migrations resolve <id>` (prova por hash) ou `--force --mfa-token` (atestação admin).
- Mitigação no produto (edge case): **DDL idempotente incremental** — `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`; pra **tipos** (Postgres NÃO tem `CREATE TYPE IF NOT EXISTS`) use guard `DO $$ BEGIN CREATE TYPE … ; EXCEPTION WHEN duplicate_object THEN null; END $$;`. **Nunca** reescreva o schema inteiro como `CREATE TABLE IF NOT EXISTS` — use migrações incrementais (`ALTER`).
- Antes de re-aplicar: **junte evidência** (histórico + classifier + status anterior) e decida "é meu ou do motor?" (`neetru-troubleshooting`).

## `neetru db migrations show` / `resolve` (observabilidade — ME2)
`show` dá a flag `applied` **por-statement** + onde/por quê parou (o `list` sozinho deixa o produto cego). `resolve` marca a redundante como `applied` (com `redundantOfMigrationId`). Confirme os subcomandos com `neetru db --help`. Use antes de re-aplicar às cegas.

## VM recriada → `applied` stale vira `pending`
Quando a VM ou o banco é recriado, migrações que constavam `applied` apontam pro banco antigo. Antes de re-aplicar no Postgres novo e vazio, as `applied` stale precisam virar `pending` (senão o dedup do ME1 pula o re-apply). Quem faz isso é o Dev Core: confirme com ele antes de assumir.

## Backup antes da destrutiva
- O backup automático do banco roda antes de migração **destrutiva** (por desenho) e, em VM, depende da versão do agente instalada (`neetru-release-gates`).
- Antes de confirmar uma destrutiva, confira com o Dev Core, pelo chat da equipe, que o backup do seu banco concluiu.

## Cold-start ≠ falha de DB
DB `degraded` logo após deploy/idle costuma ser cold-start do Core (`min-instances=0`), não falha do banco — re-poll quente (`neetru-troubleshooting`).

## Verificação
`neetru db status` · `neetru db migrations show/list`. Resolved só após deploy LIVE + o resultado do comando passar.

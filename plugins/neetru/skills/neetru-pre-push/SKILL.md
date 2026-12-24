---
name: neetru-pre-push
description: Use when an AI (Claude) is about to `git push` in ANY Neetru repo (Core, CLI, SDK, agente, libs, produtos como pdv-agiliza/gestovendas/zelo), when a push is blocked by the pre-push hook, or when setting up a NEW Neetru repo. Every Neetru repo runs the same pre-push gate before code reaches GitHub — this skill is the standard contract (steps, env flags, main-push block, fail-closed), how to adopt it in a repo that lacks it (ships a dependency-free `pre-push-gate.mjs` that detects Node/Go), and how to diagnose a red gate (flaky vs real).
---

# neetru-pre-push — o gate de pre-push

> Todo repo Neetru roda o mesmo gate na máquina de quem sobe, antes de o código chegar ao GitHub. Vale pra Core, CLI, SDK, agente, libs e **todos os produtos**. A prova de que o push passou é a saída do gate.

## O contrato (igual em todo repo)
| Regra | Comportamento |
|---|---|
| Push direto pra `main`/`master` | **Bloqueado.** Fluxo é branch → PR → merge |
| Etapas | **licencas** → **lockfile no npm 10** → typecheck → lint → **docs** (repo de produto, se `docs/**` mudou) → testes (→ build só em FULL). **Aborta na 1ª falha, nada é enviado** |
| Não deu pra calcular o que mudou | **Roda tudo** (fail-closed). Nunca pular etapa em silêncio |
| Push só de remoção de ref (`--delete`) | Não valida nada |
| `NEETRU_PREPUSH_FULL=1` | Inclui build (o `next build` pega export ilegal em `route.ts`, `'use server'` exportando não-função — coisas que tsc/vitest não pegam) |
| `NEETRU_PREPUSH_FAST=1` | Pula testes (só tipos/lint). Para iteração; **não** no push que vira PR |
| `--plan` | Mostra as etapas e sai, sem executar — com o **comando real** de cada uma (e o corpo do script npm), não só o nome |
| Ferramenta ausente do PATH (`go`, CLI `neetru`) | Etapa **pulada com aviso** (fail-open). Se a ferramenta existe e quebra, **barra o push** (fail-closed) |
| Arquivo rastreado apagado do disco sem a remoção preparada (` D`, `MD`, `AD`) | **Aviso, nunca barra**, e repetido na última linha (`[pre-push] OK`, ou `FALHOU`/`ABORTADO`, onde aparece como causa provável). Lista os arquivos e manda restaurar **só eles**: um comando em lote que roda no Git Bash e no PowerShell (não no cmd.exe), ou `git --literal-pathspecs restore -- '<caminho>'` (sem o flag, `app/[id]/` casa com `app/i/` e `app/d/`). **Nunca** `git restore .`, que joga fora toda edição não salva da árvore. Remover (`git --literal-pathspecs rm -- '<caminho>'`) só se você apagou de propósito; na dúvida, restaure |
| Etapa morta por sinal ou que nem iniciou (`0xC0000142`; falta de memória `0xC0000017`/`0xC000012D`) | **NÃO CONCLUÍDO**: barra o push do mesmo jeito, mas a última linha diz que **não é defeito do código** — confira a memória da máquina e rode de novo. Antes saía `ABORTADO em` e mandava caçar erro em código certo |
| `NEETRU_NPM_CACHE=<dir>` | Cache do npm da etapa do lockfile (`npx --cache <dir>`); sem ele vale o cache padrão do npm |
| `git config neetru.ci remoto` | **Modo CI remoto** (PC principal sem tsc, testes nem build): o gate roda SÓ a lista `neetru.prePushLeve` do `package.json` (padrão: licenças e lockfile) e imprime uma linha. `NEETRU_PREPUSH_FULL=1` vence a config. Ver a seção Modo CI remoto |

Pular o gate inteiro ou uma etapa é exceção de emergência: as chaves estão no cabeçalho do `pre-push-gate.mjs`, e o motivo vai escrito no corpo do PR. `--no-verify`, nunca.

**Duas camadas:** o pre-push é o gate **barato** de todo push. Antes de **mergear na main** roda o gate **completo** do repo (`NEETRU_PREPUSH_FULL=1`, ou `neetru ci portao <repo> <sha>` na máquina de CI; o Core tem o próprio). Cite a evidência (saída verde) no PR.

## Estado por repo (confira no repo, não decore)
- **Core** (`Neetru/neetru-core`): variante própria, escopada ao diff, com o mesmo contrato e as mesmas chaves.
- **Demais repos** (CLI, SDK, agente, libs, produtos): `scripts/pre-push-gate.mjs` (o template desta skill). Se o repo ainda não tem → adote (abaixo).

## Etapa **docs** (repos de produto — template ≥ v3)
Protocolo de docs de produto §8.3. Num repo **de produto** (tem `neetru.config.json`), quando o push muda algo em `docs/**` (ou na pasta de `docs.root`), o gate roda **`neetru docs check --changed --offline`** — a catraca: só os docs alterados contra a branch principal, com a taxonomia embutida na CLI (sem rede).
- **Erro** (FM/TI001/TI002/NM001/LK001/PB001/PR001/PR003…) **barra o push**; aviso e sugestão não.
- **Sem a CLI `neetru` ≥ 2.31.0** instalada, a etapa é **pulada com aviso** — nunca falha por falta de ferramenta. Atualize: `npm i -g @neetru/cli`.
- Não deu pra calcular o que mudou → roda a etapa (fail-closed, como o resto do gate).
- Repo sem `neetru.config.json` (CLI, SDK, agente, libs) não tem a etapa. O **Core** tem a própria checagem de docs.
- Doc quebrado que não é seu (legado)? A catraca só cobra o que você alterou: corrija o que tocou. Erro em doc alheio que você não mexeu não aparece.

## Etapa **licencas** (todo repo com `package-lock.json`)
A etapa impede que entre AGPL, SSPL ou GPL no que roda. Roda **no processo, sem rede e sem instalar nada** — lê o campo `license` de cada pacote dos `package-lock.json` rastreados pelo git. É a primeira etapa, porque leva milissegundos.
- **Barra o push:** AGPL, SSPL ou GPL num pacote que **roda** (não é só de dev). O mesmo pacote só-dev num lockfile e no que roda em outro conta como "roda".
- **Repo distribuído** (o cliente recebe o código, ex.: Zelo): `package.json` → `"neetru": { "licencas": { "distribuido": true } }` — aí a **LGPL** no que roda também barra.
- **Só avisa:** copyleft forte só em dev (ex.: `potrace`), copyleft fraco (LGPL, MPL, EPL…), fonte disponível restrita (BUSL, Elastic, Commons Clause…), licença que a regra não reconhece. "Sem licença no lockfile" (entrada antiga — o npm antigo não gravava o campo) e copyleft fraco só em dev viram **uma linha de contagem**.
- **Dupla licença:** `MIT OR AGPL-3.0` conta como MIT (quem usa escolhe). `MIT AND GPL-3.0` conta como GPL.
- **Exceção só com motivo escrito:** `"neetru": { "licencas": { "permitir": { "<pacote>": "<motivo>" } } }` — a chave é `pacote` ou `pacote@versão`; motivo vazio não vale. O pacote permitido continua aparecendo, com o motivo.
- Só npm: `yarn.lock` e `pnpm-lock.yaml` não são lidos. O Core roda a mesma regra.

## Etapa **lockfile no npm 10** (todo repo com `package-lock.json` na raiz)
Padrão da casa: **produção é Node 22 LTS e npm 10, e o lockfile tem de passar no `npm ci` do npm 10.** O PC de dev costuma ter Node 24 e npm 11, que gera um lock que o npm 10 recusa (`Missing: @emnapi/core@x from lock file`: o npm 11 omite as entradas de topo `node_modules/@emnapi/*`). A quebra só aparecia no build do deploy ou da máquina de CI, longe de quem gerou o lock.
- **O que roda:** `npx --yes npm@10 ci --dry-run --ignore-scripts --no-audit --no-fund --prefer-offline`. O `--dry-run` só monta a árvore e compara com o lock: não escreve em `node_modules` e leva uns 5 s com o `npm@10` no cache do `npx`. Por isso roda **sempre, também no `NEETRU_PREPUSH_FAST=1`**, e também com o override `neetru.prePush`. É a segunda etapa, logo depois das licenças.
- **Reprovou:** a etapa mostra o sintoma como o npm o disse e o conserto: `npx --yes npm@10 install --package-lock-only --ignore-scripts` (regenera o lock com o npm 10, sem tocar em `node_modules`). Commite o lock.
- **Falha de ambiente** (sem rede, `npm@10` fora do cache do `npx`) não é lock fora de sincronia, e o gate não manda regenerar: rode uma vez com rede, ou aponte o cache da máquina (`NEETRU_NPM_CACHE=<dir>`). Pular a etapa exige o motivo escrito (o gate recusa sem ele) e a declaração no PR.
- **Versão:** o repo declara `engines.node` `>=22` e traz `.nvmrc` e `.node-version` com `22` (LF travado no `.gitattributes`). Em **biblioteca publicada** o `engines` fica **sem teto** (`>=22`, nunca `<23`): quem consome em Node 24 não pode ganhar aviso.

## Modo **CI remoto** (o PC só edita e envia; o portão completo roda na máquina de CI)
Build, `tsc` e testes podem rodar fora do PC, na máquina de CI, e o merge só sai com o portão completo **verde no SHA da ponta**. O push ao GitHub continua passando por este gate, em modo **leve**.
- **Ligar (uma vez por clone):** `git config neetru.ci remoto`. É config **local** do clone (vale para todos os worktrees dele), **nunca `--global`**. Só o valor exato `remoto` liga; outro valor (`Remoto`, `remote`) é ignorado, com aviso. Desligar: `git config --unset neetru.ci`.
- **O que roda no modo leve:** SÓ as etapas da lista explícita `"neetru": { "prePushLeve": [...] }` do `package.json`. Sem a lista, vale `["licencas", "lockfile"]`, as etapas internas que não precisam de `node_modules` nem de build. A lista aceita `licencas`, `lockfile`, `docs` (só repo de produto) e o nome de um script do `package.json` (script que não existe barra o push). A decisão é **pela lista, não pelo nome**: o `NEETRU_PREPUSH_FAST=1` só pulava `test` e `test:*`, e o `typecheck` (no SDK, o `lint`, que é um `tsc --noEmit`) ainda rodava no PC.
- **O que nunca entra:** `typecheck`, `lint`, `test`, `test:*`, `build`, `peso` e `provar`, seja qual for a lista. Se estiver escrito lá, a etapa é tirada, com aviso.
- **UMA linha** diz que o modo está ligado: «modo CI remoto ligado (git config neetru.ci remoto): o portão completo roda na VM de CI; o merge exige o portão verde no SHA».
- **O portão completo** roda na máquina de CI com `neetru ci portao <repo> <sha>`, no commit que já está no GitHub, com `NEETRU_PREPUSH_FULL=1`, que **vence a config**: o modo leve nunca vale no portão. Merge só com o portão verde no SHA exato da ponta.

## ⚠️ Worktree novo em repo com husky: NENHUM hook roda até você gerar `.husky/_`
O husky aponta `core.hooksPath` para `.husky/_` — pasta **gerada** (gitignored) pelo `npm install`. Um `git worktree add` (inclusive os worktrees de agentes em `.claude/worktrees/`) **não tem essa pasta** e ninguém roda `npm install` nele (node_modules costuma vir por junction) → git não acha hook nenhum → **pre-commit e pre-push somem em silêncio** e o push sobe sem gate.
- **Ao criar o worktree:** `npx husky` na raiz dele (só gera `.husky/_`; não instala nada). Confira: `ls .husky/_/pre-push`.
- **Esqueceu e já empurrou:** rode o gate na mão sobre o que subiu e cite a saída no PR:
  `echo "refs/heads/<branch> $(git rev-parse HEAD) refs/heads/<branch> 0000000000000000000000000000000000000000" | node <script-do-gate-do-repo>`
- **NÃO** aponte `core.hooksPath` pro `.husky/_` da árvore principal: o `h` do husky resolve o hook relativo à própria pasta → todo worktree rodaria o gate da árvore principal (código errado).
- Repos com o template desta skill (`.githooks/` versionado + `core.hooksPath=.githooks` relativo) **não** têm o problema: a pasta existe em todo worktree.

## Adotar num repo que não tem (5 min)
1. Copie `pre-push-gate.mjs` **desta pasta da skill** pra `scripts/pre-push-gate.mjs` do repo. Sem dependências (Node ≥ 18 + git). Detecta a stack:
   - **Node:** script `typecheck`; senão `lint` se for `tsc --noEmit`; senão `npx tsc --noEmit` se houver `tsconfig.json` → `lint` → `docs` (só repo de produto com `docs/**` alterado) → `test` → (`build` em FULL).
   - **Go** (`go.mod` na raiz **ou em subpasta**): `go vet ./...` → `go test ./...` → (`go build ./...` em FULL). **Coexiste com a perna Node** — repo polyglot (`go.mod` + `package.json` na raiz) roda as duas. Sem `go` no PATH a perna sai como **aviso**, não como falha.
     - **Monorepo aninhado funciona:** se a raiz nao tem `go.mod`, o gate procura em
       profundidade 1-2 (`apps/agent/go.mod`) e roda a perna Go **dentro daquela pasta** —
       `go vet ./...` na raiz nao acha pacote nenhum. O nome da etapa mostra onde validou
       (`go vet (apps/agent)`). A varredura nao entra em `node_modules`, `vendor`, `dist`,
       `build`, `.next` nem `testdata`, pra nao validar codigo de terceiro no seu push.
     - **Para mandar voce mesmo:** declare `"neetru": { "goDir": "apps/agent" }` no
       `package.json` da raiz. O declarado vence a varredura. Se apontar pra uma pasta sem
       `go.mod`, o gate **falha dizendo isso** — configuracao errada nao pode virar perna
       que some calada.
   - Override: `package.json` → `"neetru": { "prePush": ["typecheck", "test"] }`. **Substitui a auto-detecção inteira** (o repo assumiu o controle e pode delegar por app), mas honra FAST (pula `test` e `test:*`) e FULL (acrescenta `build`) igual a ela.
   - **Monorepo multi-stack** (`apps/painel` Node + `apps/agent` Go): declare o override com scripts de raiz que delegam por app. O `--plan` imprime o **comando real** de cada etapa — o nome do script **e** o corpo dele no `package.json` —, então o que roda por app fica visível.
2. Ligue o hook **sem dependência nova** (não mexe em lockfile):
   ```sh
   mkdir -p .githooks
   printf '#!/usr/bin/env sh\nexec node "$(dirname "$0")/../scripts/pre-push-gate.mjs" "$@"\n' > .githooks/pre-push
   git update-index --add --chmod=+x .githooks/pre-push   # Windows não guarda +x sozinho
   printf '.githooks/* text eol=lf\n' >> .gitattributes     # hook sempre com LF
   printf 'scripts/*.mjs text eol=lf\n' >> .gitattributes   # gate copiado sempre com LF
   git config core.hooksPath .githooks
   ```
   - **`.gitattributes` com `.githooks/* text eol=lf` é obrigatório:** em máquina com `core.autocrlf=true` (padrão do Git no Windows) o checkout grava o hook com CRLF, o shebang vira `sh\r` e o hook quebra.
   - **`scripts/*.mjs text eol=lf` também é obrigatório:** o gate começa com shebang (`#!/usr/bin/env node`). Com `core.autocrlf=true` o checkout grava `#!...\r\n`, o vite não reconhece o shebang e todo teste em vitest que importe `scripts/pre-push-gate.mjs` morre em `SyntaxError: Invalid or unexpected token`. Repo que já tem `* text=auto eol=lf` está coberto. Confira depois do `git add`: `git ls-files --eol scripts/pre-push-gate.mjs` tem que mostrar `eol=lf` na coluna `attr/` e `w/lf` (a cópia no disco; se der `w/crlf`, o arquivo copiado já veio com CRLF — apague e rode `git checkout -- scripts/pre-push-gate.mjs` depois do commit).
   - No `package.json`, o `prepare` liga o gate pra quem clona e roda `npm install`. Use a forma **portátil** — só age se existir `.git` (arquivo ou pasta, então funciona em worktree) e nunca falha:
     ```json
     "prepare": "node -e \"try{if(require('fs').existsSync('.git'))require('child_process').execFileSync('git',['config','core.hooksPath','.githooks'],{stdio:'ignore'})}catch{}\""
     ```
     **Não** use `git config core.hooksPath .githooks || true`: no Windows o npm roda o script no `cmd.exe`, onde `true` não existe — se o `git config` falhar (ex.: pasta sem `.git`), o `|| true` vira erro e quebra o `npm install`.
   - Repo que já usa **husky**: ponha a linha `exec node …` no `.husky/pre-push`; não troque o mecanismo.
3. Teste: `node scripts/pre-push-gate.mjs --plan < /dev/null` (o gate lê o stdin antes de olhar a flag; sem o redirecionamento, num shell não interativo ele fica esperando) e um push de branch real. Pra validar o gate sem empurrar, use **`git hook run pre-push --to-stdin=<arquivo> -- origin <url>`** — ele monta o env que o git entrega no push (num worktree, `GIT_DIR=<repo>/.git/worktrees/<nome>`). `sh .githooks/pre-push` direto **não** reproduz esse env e esconde o problema abaixo.
   - **Etapas rodam sem `GIT_DIR` & cia** (template ≥ v2, `sanitizeGitEnv`): o git exporta pro hook as variáveis de repositório (`GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`…), e qualquer `git` disparado por um teste herdava isso e operava no **repo do push**, não na pasta temporária (um `git init --bare` de teste pode deixar o clone real com `core.bare=true`, `user.name` de teste e um commit "init"). Se a suíte do repo chama `git`, faça também nos testes: env saneado explícito em todo `git`, `cwd` no tmpdir e um `setupFiles` do vitest que remove essas variáveis do `process.env`.
4. Documente no `CLAUDE.md`/`AGENTS.md` do repo (seção "Gate de pre-push" — modelo na skill `neetru-produto-md`).

## Gate vermelho — diagnosticar antes de pular
- **Rode de novo a etapa isolada** (`npm test -- <arquivo>`, `npx vitest run <arquivo>`). Passou isolada e falha na suíte = flaky/recurso, não bug.
- **`Failed to load url @neetru/<lib>`:** primeiro cheque BOM — `head -c3 node_modules/@neetru/<lib>/package.json | od -An -tx1` dando `ef bb bf` = versão publicada com BOM (Node tolera, Vite não). Aconteceu com `sql-guard 0.1.7`, `pii-mask 0.1.1` e mais 3 — atualize pra versão corrigida; reparo local só enquanto não sai: tirar os 3 bytes do arquivo em `node_modules` (não commita nada). Sem BOM e sem `dist` = install parcial → `npm ci`, **nunca com outra sessão mexendo no mesmo repo** (se não pode agora, é skip legítimo — declare no PR).
- **Testes que passam isolados falham no gate logo depois de um push, e o repo fica "estranho"** (`fatal: this operation must be run in a work tree`, commits que você não fez, `user.name` de teste): teste chamando `git` herdou o `GIT_DIR` do hook. Cheque `git config --local --list` (`core.bare`, `user.*`, `commit.gpgsign`) e `git reflog`; repare (`core.bare false`, `--unset` das chaves de teste, `reset --mixed` pro último commit legítimo — backup da config antes) e atualize o template pro v2.
- **Falha real no seu diff:** conserte. É pra isso que o gate existe.

## Quando pular é aceitável (e como)
Só quando a falha é **comprovadamente não-relacionada ao seu diff** (ambiente local quebrado, flaky conhecido) **e** você não pode consertar agora. Aí, no corpo do PR: o que falhou, por que não é do diff, a evidência (qual etapa passou isolada). "Tava demorando" **não** é motivo — use `NEETRU_PREPUSH_FAST=1` nos pushes intermediários.

## Nunca
- `git push --no-verify` escondido (é o mesmo skip, sem rastro).
- Desligar/editar o hook pra passar.
- Declarar "CI verde" sem a saída do gate: a evidência é a saída do gate (o local ou o portão completo).

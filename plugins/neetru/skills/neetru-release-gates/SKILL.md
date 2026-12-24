---
name: neetru-release-gates
description: Use when a VM feature a Neetru product needs depends on the agent version installed on the VM — db apply, runtime logs (`neetru logs`), backup — and you must check "is it actually on the VM?" before declaring a feature broken or fixed. Covers "merged ≠ live" and why a Core command existing does NOT mean the VM side already has it. For the deploy flow see `neetru-deploy`; for migrations see `neetru-migrations`.
---

# neetru-release-gates — "mesclado ≠ instalado na VM"

> O agente Linux (`Neetru/neetru-agent-service-vm`) roda em cada VM e executa o que o Core pede. Uma capacidade só funciona se a versão do agente **instalada na VM** já a tiver. Código mesclado não é versão instalada.

## Regra mestra
Antes de usar ou diagnosticar uma capacidade de VM: **confira a versão do agente no campo** (`neetru servers list` → `agentVersion`) e pergunte no chat da equipe em que versão a capacidade entrou. O Core ter o comando **não** garante que a VM tenha o lado dela.

## Sinais de "ainda não está na VM"
| Capacidade | Sinal |
|---|---|
| Migração de produção na VM | `Unknown command` no resultado do comando |
| Logs de runtime (`neetru logs`) | logs vazios ou 410 |
| Backup do banco antes da migração destrutiva | a confirmação não aplica e o comando diz que o backup não concluiu |

## Versão nova, comportamento velho
Se a versão não muda depois de uma atualização, ou muda e o comportamento continua o antigo, não dispare atualização em loop. Junte a versão do campo, o resultado do comando e a hora com fuso, e leve ao Dev Core pelo chat da equipe.

## Comando parado?
A verdade é o **resultado do comando** (`status` e `result`), não o registro do deploy.

## Versão do agente é do dono
Gerar ou promover versão do agente exige autorização do dono, igual a publish e deploy. Cobre pelo chat da equipe; não tente publicar.

# @neetru/pii-mask

Mascaramento de PII (dados pessoais) do Neetru Core DB. Mascara um result set,
**no servidor**, antes de ele chegar à UI staff do visualizador de banco em
produção. É uma salvaguarda crítica de **LGPD** (Lei Geral de Proteção de Dados).

## O que faz

Recebe as linhas vindas do banco e um mapa coluna → política, e devolve as
linhas com cada coluna mascarada segundo a sua política. Função pura,
isomórfica, **zero dependências de runtime**.

## Princípio fail-closed

A decisão de segurança cravada deste pacote: **uma coluna que NÃO está
explicitamente classificada é mascarada genericamente.** O staff marca uma
coluna como `'safe'` explicitamente para desmascará-la — nunca o contrário.

O fail-closed atua em duas camadas:

1. **Coluna não classificada** — uma coluna ausente do mapa `columns` é tratada
   como `'generic'`. Uma coluna nova que ninguém classificou ainda **nunca
   vaza**: ela já chega mascarada.
2. **Valor que não parseia** — dentro de uma política tipada
   (`email`/`cpf`/`phone`/`card`), um valor que não é string, ou é uma string
   que não casa com a forma esperada, **cai para o mascaramento `'generic'`**.
   Nunca se deixa passar um valor que não parseou como o esperado.

Um `null`/`undefined` permanece `null`/`undefined` sob qualquer política — um
nulo não é PII.

## API

```ts
import { maskResultSet, type MaskOptions } from '@neetru/pii-mask';

const opts: MaskOptions = {
  columns: {
    id: 'safe',
    email: 'email',
    cpf: 'cpf',
    // coluna `endereco` AUSENTE → tratada como 'generic' (fail-closed)
  },
};

const out = maskResultSet(
  [{ id: 1, email: 'joao.silva@gmail.com', cpf: '123.456.789-09', endereco: 'Rua X, 42' }],
  opts,
);

out.rows;
// [{ id: 1, email: 'jo********@g****.com', cpf: '***.***.***-09', endereco: '●●●●' }]
out.maskedColumns;
// ['cpf', 'email', 'endereco']  — colunas com política não-'safe', ordenadas
```

### Políticas (`MaskPolicy`)

| Política    | Comportamento |
|-------------|---------------|
| `'safe'`    | Passa o valor sem alteração. Não entra em `maskedColumns`. |
| `'generic'` | Substitui o valor inteiro por `●●●●` (U+25CF × 4). Zero vazamento. |
| `'email'`   | Mantém 2 chars do local + 1 char do domínio + o TLD. `joao.silva@gmail.com` → `jo********@g****.com`. |
| `'cpf'`     | CPF brasileiro: mantém só os 2 últimos dígitos → `***.***.***-NN`. |
| `'phone'`   | Telefone: mantém só os 4 últimos dígitos, preserva separadores. |
| `'card'`    | Cartão de pagamento (padrão PCI): mantém só os 4 últimos → `**** **** **** NNNN`. |

### `maskResultSet(rows, opts)`

Função **pura** — não muta o array de entrada nem os objetos linha; devolve
linhas novas. Determinística: mesma entrada → mesma saída.

- `rows` — `Record<string, unknown>[]`, as linhas do banco.
- `opts.columns` — mapa coluna → `MaskPolicy`. Coluna ausente = `'generic'`.
- Retorna `{ rows, maskedColumns }`. `maskedColumns` lista, ordenada e sem
  duplicatas, as colunas cuja política não é `'safe'` (a política de
  mascaramento foi aplicada, independentemente de os valores serem `null`).
- `rows` vazio → `{ rows: [], maskedColumns: [] }`.

## Estado

Implementado (M0). Suíte vitest cobrindo fail-closed por coluna não
classificada, fallback genérico de política tipada, todas as políticas,
pureza e correção de `maskedColumns`.

## `scrubText`: dado pessoal em texto livre

Para mensagem de erro, pilha de chamadas e linha de log, onde não existe coluna para classificar.

```ts
import { scrubText } from '@neetru/pii-mask';

scrubText('Conta ana@exemplo.com, CPF 529.982.247-25, não existe');
// 'Conta [email], CPF [cpf], não existe'
```

| Tira | Vira |
|---|---|
| e-mail | `[email]` |
| CPF e CNPJ (inclusive o CNPJ com letras) | `[cpf]`, `[cnpj]` |
| telefone do Brasil, com e sem DDI, e de outro país com `+` | `[phone]` |
| número de cartão | `[card]` |
| chave de acesso de nota e outro número com 20 dígitos ou mais | `[number]` |
| IPv4 e IPv6 | `[ip]` |
| JWT, `Bearer`, `Basic` e chaves de API | `[jwt]`, `Bearer [redacted]`, `nrt_[redacted]` |
| usuário e senha dentro de um endereço | `[credentials]` |
| o que vem depois de `?` num endereço | `?[query]` |

**Fica como está:** UUID, id de documento, hash, data e hora, versão, posição no arquivo (`:12:345`) e valor em reais.

**Limites:**
- Só acha o que tem forma. Nome e endereço escritos numa frase não são achados.
- Limpe **antes** de cortar o texto: meio e-mail passa.
- Na dúvida, tira. Um número qualquer de 11 dígitos sai como CPF ou telefone, e `98765.4321` sai como telefone.
- Depois de `?`, tira o que tem `=` ou 20 caracteres ou mais. Um código curto sozinho (`/entrar?K7QW2M`) fica, e um
  código no caminho (`/convites/…`) também: não mande o endereço da página num texto.

**Contrato:** rodar duas vezes dá o mesmo texto (a função repete até nada mudar, no máximo 4 vezes), e o tempo cresce em linha reta com o tamanho. Os casos ficam em
`vectors/scrub-text.json` (`@neetru/pii-mask/vectors/scrub-text.json`), que serve de prova também para quem porta a
função para outra linguagem: os padrões são todos aceitos pelo RE2.

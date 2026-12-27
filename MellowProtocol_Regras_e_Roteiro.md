# MellowProtocol — Regras de Implementação e Roteiro Técnico Completo

> Especificação de implementação derivada dos Capítulos 2 e 3 da dissertação. Serve como roteiro para a construção do protocolo e segue a Tabela de mapeamento δ e a Tabela de rastreabilidade do Capítulo 3.

---

## Correspondência com a dissertação

O autômato implementado é o do Capítulo 3 (metodologia e rastreabilidade), com **8 estados** e sem `CONCLUIDO_ARBITRAGEM`. Os desfechos da arbitragem são registrados por eventos, e não por estados adicionais. É o Capítulo 3 que estabelece a regra de identidade nominal entre a MEFD e o código (Seção 6).

---

## 1. Vetor de parâmetros imutáveis `P`

Registrado no construtor, imutável após a implantação:

```
P = ⟨ αc, αp, v, τ_aceite, τ_financ, τ_exec, Δt_insp, CID_spec, αa, αa2, Δt5, Δt6 ⟩
```

| Parâmetro | Tipo Solidity | Semântica |
|---|---|---|
| `αc` | `address` | Contratante — inicia a solicitação, deposita o colateral |
| `αp` | `address` | Prestador — aceita e recebe o pagamento final |
| `v` | `uint256` | Valor do serviço, em unidades mínimas de um **token ERC-20 estável** (não em ETH/POL nativo; custódia via `IERC20`) |
| `τ_aceite` | `uint256` | Timestamp Unix absoluto limite para `aceitar()` |
| `τ_financ` | `uint256` | Timestamp Unix absoluto limite para `financiar()` após aceite |
| `τ_exec` | `uint256` | Timestamp Unix absoluto limite para conclusão física do serviço |
| `Δt_insp` | `uint256` | Intervalo **relativo** de inspeção concedido ao contratante após a entrega |
| `CID_spec` | `string` | CID IPFS do documento de escopo técnico |
| `αa` | `address` | Árbitro principal (`arbitragem`), autorizado a executar σ8 em (τ_disp, τ_disp + Δt5] |
| `αa2` | `address` | Árbitro substituto (`arbitragemSubstituta`), autorizado a executar σ8 em (τ_disp + Δt5, τ_disp + Δt5 + Δt6] |
| `Δt5` | `uint256` | Intervalo **relativo** da janela do árbitro principal, contado a partir de τ_disp |
| `Δt6` | `uint256` | Intervalo **relativo** da janela do árbitro substituto, contado a partir de τ_disp + Δt5 |

**Parâmetro adicional de implementação (não literal no vetor P do texto, mas tecnicamente necessário):**

| Parâmetro | Tipo Solidity | Semântica |
|---|---|---|
| `token` | `IERC20` (imutável) | Endereço do token ERC-20 estável usado para custódia, definido no construtor junto com `P`. Em produção, o endereço de uma stablecoin real (ex.: USDC na Polygon); nos testes, um `MockERC20`. |

No construtor, os parâmetros seguem a ordem `(αc, αp, v, τ_aceite, τ_financ, τ_exec, Δt_insp, CID_spec, token, αa, αa2, Δt5, Δt6)`.

**Validação no construtor.** A implantação reverte se alguma das premissas de instanciação de P não for satisfeita:

| Condição | Erro |
|---|---|
| `αc`, `αp`, `αa`, `αa2` ou `token` igual ao endereço zero | `EnderecoInvalido` |
| `αc = αp` | `EnderecoInvalido` |
| `αa ∈ {αc, αp}` ou `αa2 ∈ {αc, αp, αa}` | `ArbitroInvalido` |
| `v = 0` | `ValorInvalido` |
| fora de `t0 < τ_aceite < τ_financ < τ_exec` | `PrazosInvalidos` |
| `Δt_insp = 0`, `Δt5 = 0` ou `Δt6 = 0` | `PrazosInvalidos` |

A verificação dos árbitros impede que uma parte figure como árbitro, mas não garante independência: uma parte pode indicar um endereço que controla. A conferência dos árbitros antes de σ1 cabe ao prestador, e antes de σ2 ao contratante.

## 2. Conjunto de estados `S` (enum, ordem exata)

```solidity
enum EstadoContrato {
    CRIADO,
    ACEITO,
    FINANCIADO,
    EM_EXECUCAO,
    ENTREGUE,
    EM_DISPUTA,
    CONCLUIDO,
    CANCELADO
}
```

`F = {CONCLUIDO, CANCELADO}` — estados absorventes, sem transições de saída.

## 3. Alfabeto de eventos `Σ` (funções `external`, nomes idênticos)

| Símbolo | Assinatura | Ator autorizado |
|---|---|---|
| σ1 | `aceitar()` | `αp` |
| σ2 | `financiar()` | `αc` |
| σ3 | `iniciarExecucao()` | `αp` |
| σ4 | `confirmarEntrega(string[] cids)` | `αp` |
| σ5 | `aprovarPagamento()` | `αc` |
| σ6 | `abrirDisputa(string[] cids)` | `αc` ou `αp` |
| σ7 | `acionarWatchdog()` | qualquer endereço (público) |
| σ8 | `executarDecisao(uint256 valor)` | `αa` até τ_disp + Δt5; `αa2` em (τ_disp + Δt5, τ_disp + Δt5 + Δt6] |

As janelas de σ8 são exclusivas: em cada instante, no máximo um árbitro pode decidir. Fora da sua janela, o árbitro principal recebe `PrazoExpirado`; o substituto recebe `PrazoNaoExpirado` antes da sua janela e `PrazoExpirado` depois dela. Qualquer outro endereço recebe `NaoAutorizado`.

## 4. Matriz completa da função de transição δ(s, σ)

| Estado \ σ | σ1 | σ2 | σ3 | σ4 | σ5 | σ6 | σ7 | σ8 |
|---|---|---|---|---|---|---|---|---|
| CRIADO | ACEITO | ∅ | ∅ | ∅ | ∅ | ∅ | CANCELADO | ∅ |
| ACEITO | ∅ | FINANCIADO | ∅ | ∅ | ∅ | ∅ | CANCELADO | ∅ |
| FINANCIADO | ∅ | ∅ | EM_EXECUCAO | ∅ | ∅ | ∅ | EM_DISPUTA | ∅ |
| EM_EXECUCAO | ∅ | ∅ | ∅ | ENTREGUE | ∅ | ∅ | EM_DISPUTA | ∅ |
| ENTREGUE | ∅ | ∅ | ∅ | ∅ | CONCLUIDO | EM_DISPUTA | CONCLUIDO | ∅ |
| EM_DISPUTA | ∅ | ∅ | ∅ | ∅ | ∅ | ∅ | CONCLUIDO | CONCLUIDO |
| CONCLUIDO | ∅ | ∅ | ∅ | ∅ | ∅ | ∅ | ∅ | ∅ |
| CANCELADO | ∅ | ∅ | ∅ | ∅ | ∅ | ∅ | ∅ | ∅ |

A matriz tem 13 células definidas e 51 células ∅.

**Células ∅.** Nenhuma célula ∅ tem cláusula de exclusão explícita: a guarda de estado da função (`emEstado`) rejeita a chamada com `EstadoInvalido`. Não há `else revert(...)` genérico; a lacuna permanece implícita, como o texto formaliza.

**Regra específica de `financiar()` (σ2) — custódia via ERC-20:**

O texto define `v` em unidades mínimas divisíveis de um token estável ERC-20, e não em ETH/POL nativo. Por isso `financiar()` **não é `payable`**: ela transfere o token via `transferFrom`, o que exige `approve` prévio do contratante:

```solidity
function financiar() external nonReentrant apenasContratante emEstado(EstadoContrato.ACEITO) {
    estado = EstadoContrato.FINANCIADO;
    emit ContratoFinanciado(msg.sender, v);

    uint256 saldoAntes = token.balanceOf(address(this));
    token.safeTransferFrom(msg.sender, address(this), v);
    uint256 saldoDepois = token.balanceOf(address(this));
    if (saldoDepois - saldoAntes != v) revert DepositoInvalido();
}
```

A verificação `saldoDepois - saldoAntes == v` é o mecanismo de verificação de diferencial de depósitos pós-execução (balance delta check) citado na prova de S1 (Capítulo 3). Ela protege contra tokens fee-on-transfer ou rebasing que não creditam exatamente `v`. `SafeERC20.safeTransferFrom` (OpenZeppelin) substitui o `IERC20.transferFrom` direto para tratar tokens que não retornam `bool` de forma padronizada (ex.: USDT).

O estado é gravado antes da chamada ao token (checks-effects-interactions), e `nonReentrant` cobre a função: sem essa proteção, um token com gancho no remetente, à semelhança do ERC-777, poderia reentrar em σ7 durante o depósito. Se o depósito for incompleto, a reversão desfaz também a gravação do estado. As funções de **saída** de fundos (`aprovarPagamento`, `acionarWatchdog` em ENTREGUE e em EM_DISPUTA, e `executarDecisao`) usam `safeTransfer` para o(s) destinatário(s) e também são `nonReentrant`. As duas saídas de EM_DISPUTA (σ8 e σ7) compartilham a mesma liquidação interna, `_liquidarDisputa(valorAoPrestador)`, que grava `CONCLUIDO`, emite `DisputaResolvida` e transfere `valorAoPrestador` a αp e `v − valorAoPrestador` a αc, omitindo transferências de valor zero.

## 5. Watchdog timers (relógios C = {Δt1, Δt2, Δt3, Δt4, Δt5 + Δt6})

| Timer | Estado ativo | Condição | Transição | Destino financeiro |
|---|---|---|---|---|
| Δt1 | CRIADO | `t > τ_aceite` | → CANCELADO | Sem saldo, retorno nulo |
| Δt2 | ACEITO | `t > τ_financ` | → CANCELADO | Sem saldo, retorno nulo |
| Δt3 | FINANCIADO ou EM_EXECUCAO | `t > τ_exec` | → EM_DISPUTA (grava τ_disp) | Ativos congelados p/ arbitragem |
| Δt4 | ENTREGUE | `t > τ_ent + Δt_insp` | → CONCLUIDO | Liberação automática a `αp` |
| Δt5 + Δt6 | EM_DISPUTA | `t > τ_disp + Δt5 + Δt6` | → CONCLUIDO | Divisão igual: `⌊v/2⌋` a `αp` e `v − ⌊v/2⌋` a `αc` |

`τ_ent` é o `block.timestamp` gravado dinamicamente na transição EM_EXECUCAO → ENTREGUE. `τ_disp` é o `block.timestamp` gravado na entrada em EM_DISPUTA, tanto por σ6 quanto por σ7 em Δt3. Ao contrário de τ_aceite, τ_financ e τ_exec, nenhum dos dois é fixado na implantação. `acionarWatchdog()` lê o estado corrente e aplica a guarda correspondente: uma única função pública despacha os 5 casos, todos com `block.timestamp`.

**Janelas de EM_DISPUTA.** A partir de τ_disp, o tempo se divide em três intervalos consecutivos e disjuntos:

```
τ_disp ──────────── τ_disp+Δt5 ─────────────── τ_disp+Δt5+Δt6 ──────────►
   só αa (σ8)           │   só αa2 (σ8)            │  qualquer conta: σ7 → divisão igual
   t ≤ τ_disp+Δt5       │   τ_disp+Δt5 < t ≤ …+Δt6 │  t > τ_disp+Δt5+Δt6
```

Em cada instante há exatamente um caminho de liquidação habilitado. As guardas comparam o tempo decorrido desde τ_disp (`block.timestamp − τ_disp`) com Δt5 e Δt6, sem somar prazos, para que nenhum valor de P faça a conta estourar e bloquear a saída de EM_DISPUTA. A saída de EM_DISPUTA, portanto, não depende de os árbitros responderem: no pior caso, σ7 liquida por divisão igual. Quando `v` é ímpar, a unidade restante fica com o contratante, resultado direto da divisão inteira.

## 6. Regra de rastreabilidade nome-a-nome (Cap. 3, Seção 3.3)

- `S` → `enum EstadoContrato`, rótulos idênticos, mesma ordem.
- `Σ` → as 8 funções `external`, nomes e assinaturas idênticos.
- `δ` → uma guarda de estado por função, `emEstado(X)` (`if (estado != X) revert EstadoInvalido()`), e a atribuição `estado = EstadoContrato.Y` no corpo, onde (X, Y) vem diretamente da linha correspondente da matriz.
- Transições indefinidas → ausência de guarda habilitada, sem cláusula explícita.

Não há nomenclatura de código independente que precise ser reconciliada depois com a especificação.

## 7. Stack técnica

- **Solidity 0.8.20** — aritmética checked nativa, sem SafeMath.
- **Custom Errors** (`error EstadoInvalido();` etc.) em vez de `require(cond, "string")`, o que reduz o calldata das reversões.
- **OpenZeppelin v5.x**: `ReentrancyGuard` (`nonReentrant` nas funções que movimentam fundos) e `Clones` (EIP-1167) na variante experimental implantada por fábrica.
- **Token de custódia:** ERC-20 estável, não ETH/POL nativo. `financiar()` usa `SafeERC20.safeTransferFrom` com verificação de diferencial de saldo pós-execução (balance delta check), e não `payable`. O endereço do token é parâmetro imutável do construtor (Seção 1).
- **Saídas de fundos** (`aprovarPagamento`, watchdog Δt4, watchdog em EM_DISPUTA e `executarDecisao`) usam `SafeERC20.safeTransfer` para o(s) destinatário(s), protegidas por `nonReentrant`.
- **Otimizador:** `{ enabled: true, runs: 200 }`, com `viaIR: true`, no `hardhat.config.ts`.
- **Ordem checks-effects-interactions** em toda função que move fundos, o que sustenta a prova de S1/S2 por inspeção e evita o alerta `reentrancy-eth` do Slither.
- **Evento de liquidação da disputa:** `DisputaResolvida(address contratante, address prestador, uint256 valorLiberado)`, emitido em `executarDecisao` e na divisão igual de `acionarWatchdog`; neste último caso, precedido de `WatchdogAcionado(EM_DISPUTA, CONCLUIDO)`.

---

# Roteiro de Testes, Gás e Auditoria Estática

## Fase A — Suíte de testes (Mocha + Chai + Hardhat, TypeScript)

**Fixture.** Como a custódia é via ERC-20, toda suíte usa um token de teste: `contracts/mocks/MockERC20.sol`, um ERC-20 mintável sem restrições (OpenZeppelin `ERC20` com `mint(address, uint256)` público, exclusivo do ambiente de teste). A fixture comum (`test/fixtures.ts`) implanta o token, credita `v` ao contratante e registra o `approve` prévio:

```typescript
const token = await MockERC20.deploy("Mock USD", "mUSD", 6);
await token.mint(contratante.address, valorServico);
await token.connect(contratante).approve(await mellow.getAddress(), valorServico);
```

Sem esse `approve`, `financiar()` reverte por `ERC20InsufficientAllowance`, um erro do token e não da lógica do MellowProtocol.

Suítes em `test/`:

1. **`nominal.test.ts`** — caminho nominal completo `CRIADO → ACEITO → FINANCIADO → EM_EXECUCAO → ENTREGUE → CONCLUIDO` via σ1, σ2, σ3, σ4 e σ5, com verificação dos eventos e do saldo em cada etapa.

2. **`watchdog.test.ts`** — um teste isolado por relógio (Δt1–Δt4 e a divisão igual em EM_DISPUTA), com avanço do relógio da rede local para simular a expiração de cada prazo e confirmar a transição determinística:
   - Δt1: CRIADO parado além de τ_aceite → σ7 leva a CANCELADO.
   - Δt2: ACEITO parado além de τ_financ → σ7 leva a CANCELADO.
   - Δt3: FINANCIADO/EM_EXECUCAO além de τ_exec → σ7 leva a EM_DISPUTA.
   - Δt4: ENTREGUE além de τ_ent + Δt_insp → σ7 leva a CONCLUIDO, com liberação a αp.
   - EM_DISPUTA além de τ_disp + Δt5 + Δt6 → σ7 leva a CONCLUIDO, com divisão igual (inclusive com `v` ímpar).
   - `acionarWatchdog()` reverte quando chamado **antes** do prazo (guarda temporal não satisfeita) e nos estados sem relógio ativo.

3. **`accessControl.test.ts`** — chamadas por atores não autorizados (ex.: `aceitar()` chamado pelo contratante em vez do prestador), que revertem com o custom error correto (`NaoAutorizado`) e deixam o saldo inalterado; inclui cada árbitro fora da sua janela.

4. **`reentrancy.test.ts`** — um contrato *exploiter* tenta reentrar via `fallback` durante as funções de liberação de fundos (σ5, σ7 em ENTREGUE, σ7 em EM_DISPUTA e σ8) e durante o depósito (σ2); `nonReentrant` bloqueia a chamada recursiva.

5. **`matrizEstados.test.ts`** — as 64 células da matriz δ (Seção 4), com as 51 células ∅ revertendo com `EstadoInvalido`.

6. **`dispute.test.ts`** — σ6 e σ8 (decisão parcial, integral e valor inválido), fronteiras das janelas exclusivas dos dois árbitros, validação do construtor (Seção 1) e verificação de diferencial de saldo com token fee-on-transfer.

7. **`fuzzS1.test.ts`** — teste de propriedade do invariante S1, com semente fixa, contra um modelo de referência escrito a partir da especificação.

8. **`experimental/`** — a mesma verificação aplicada à variante clonável.

**Meta de cobertura:** ≥ 95% das arestas de transição de estado. `solidity-coverage` mede linhas e ramos do código; a cobertura das células de δ é verificada uma a uma em `matrizEstados.test.ts`.

```bash
npx hardhat coverage
```

## Fase B — Análise de gás e viabilidade econômica

1. O gás de cada uma das 8 funções é medido por recibo (`receipt.gasUsed`) em `scripts/medirGasReal.ts`, nos ciclos nominal, com disputa (decisão do principal, decisão do substituto e divisão igual), de inexecução e via watchdog. O `hardhat-gas-reporter` fica como apoio, porque suas médias misturam ramos de custo diferentes de uma mesma função.
2. A conversão para BRL segue a fórmula:

```
C_BRL(f) = G(f) × P_gas × 10⁻⁹ × P_POL × P_USD/BRL
```

onde `G(f)` é o gás consumido pela função `f`, `P_gas` a mediana do gas price em Gwei na Polygon (últimos 30 dias), `P_POL` a cotação POL/USD e `P_USD/BRL` a taxa de câmbio.

3. O custo agregado do ciclo de vida completo (σ1→σ5 ou caminho de disputa) é comparado ao teto:

```
Σ C_BRL(ciclo completo) ≤ 1,5% × R$ 200,00 = R$ 3,00
```

4. A economia de implantação do padrão Minimal Proxy (EIP-1167) é medida sobre a variante experimental implantada por fábrica.

## Fase C — Auditoria estática (Slither)

```bash
pip install slither-analyzer
slither . --exclude-dependencies
```

Detectores prioritários, verificados explicitamente:
- `reentrancy-eth` / `reentrancy-no-eth`
- `unchecked-transfer`
- `controlled-delegatecall`
- `suicidal`

**Critério de conformidade:** zero alertas de severidade Alta ou Média em aberto. Cada alerta encontrado, inclusive os de severidade Baixa/Informacional, é documentado com a justificativa de aceite ou correção no capítulo de experimentos.

## Fase D — Critério de sucesso consolidado (4 condições conjuntivas)

O protocolo só é considerado validado se **todas** as condições abaixo forem satisfeitas simultaneamente:

1. As propriedades formais S1 (integridade do saldo), S2 (unicidade do destinatário) e L1 (ausência de deadlock/vivacidade) permanecem verificáveis por inspeção sobre o código, fiéis ao mapeamento das Seções 4 e 6 deste documento.
2. Cobertura de testes ≥ 95% das arestas de δ (Fase A).
3. Custo agregado de gás do ciclo de vida completo ≤ 1,5% de R$ 200,00 (Fase B).
4. Zero alertas Alta/Média no Slither (Fase C).

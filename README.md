# MellowProtocol

Implementação de referência da MEFD (Máquina de Estados Finita Determinística) formalizada nos Capítulos 2 e 3 da dissertação. Ver [MellowProtocol_Regras_e_Roteiro.md](MellowProtocol_Regras_e_Roteiro.md) para a especificação completa, [RELATORIO_EXPERIMENTOS.md](RELATORIO_EXPERIMENTOS.md) para os resultados consolidados de testes, gás e auditoria estática, e [DOCUMENTACAO_TECNICA.md](DOCUMENTACAO_TECNICA.md) para a documentação técnica completa (requisitos, metodologia, funcionamento, fluxogramas e descrição de cada arquivo).

## Estrutura

```
contracts/
  MellowProtocol.sol        — contrato principal (S, Σ, δ, watchdog, árbitro
                                principal e substituto, divisão igual)
  interfaces/IArbitration.sol
  mocks/                     — MockERC20, MaliciousERC20, FeeOnTransferERC20,
                                ReentrancyExploiter (uso exclusivo em testes)
  experimental/              — MellowProtocolClonable + MellowProtocolCloneFactory
                                (EIP-1167 via Clones.cloneWithImmutableArgs —
                                ver RELATORIO_EXPERIMENTOS.md, Seção 3.3)
  comparadores/kleros/       — custódia arbitrável do Kleros, copiada sem alterações
                                (solc 0.4.24), usada só na comparação de gás
test/
  fixtures.ts                — deploy padrão reutilizado pelas suítes
  nominal.test.ts             — caminho σ1→σ5 completo
  accessControl.test.ts       — controle de acesso por ator
  matrizEstados.test.ts       — varredura completa da matriz δ (64 células)
  watchdog.test.ts            — timers Δt1–Δt4 e divisão igual em EM_DISPUTA
  reentrancy.test.ts          — proteção nonReentrant nas 4 saídas de fundos e em σ2
  dispute.test.ts             — σ6/σ8, janelas dos árbitros, construtor,
                                balance delta check
  fuzzS1.test.ts              — teste de propriedade de S1 contra modelo de referência
  experimental/clonable.test.ts — correção funcional e gás da fábrica de clones
  experimental/clonableConformidade.test.ts — matriz δ, transições, acesso,
                                reentrância e S1 sobre o clone (79 testes)
scripts/
  medirGasReal.ts             — gás por recibo (receipt.gasUsed), não por
                                média do gas-reporter, inclusive sobre o clone;
                                com TOKEN, repete os ciclos com tokens reais no fork
  tracoDemonstracao.ts        — traço dos seis ciclos de demonstração
                                (saída em scripts/out/tracoDemonstracao.json)
  cicloAmoy.ts                — ciclos nominal e com disputa na Polygon Amoy
                                (MockERC20 ou USDC de teste, três repetições)
  inspecionarTokens.ts        — controles administrativos de USDC, BRZ e BRL1 (fork)
  testeH3Fork.ts              — premissa H3 com bloqueio e pausa reais (fork)
  conferirRegrasGas.ts        — confere se o Hardhat cobra o gás como a rede do fork
  precoGasRedes.ts            — mediana de 30 dias do preço do gás e tempo de bloco
                                das cinco redes, calculados da própria cadeia
  taxaL1.ts                   — taxa de dados na Ethereum dos rollups (oráculos)
  custoRedes.ts               — custo em R$ por rede, nominal e conservador
  compararKleros.ts           — gás da custódia do Kleros nos cenários equivalentes
  lib/fork.ts                 — funções comuns aos scripts que rodam no fork
  lib/chicago.ts              — recálculo do gás com as regras da Polygon (hardfork Chicago)
modelo/
  mellow_uppaal.xml           — autômato temporizado para o UPPAAL
  explorar_discreto.py        — exploração discreta do mesmo autômato
gas.py                        — mediana de 30 dias de P_gas (Owlracle) e
                                conversão para BRL; requer OWLRACLE_API_KEY
```

## Comandos

```bash
npm install
npm run compile     # hardhat compile
npm test            # suíte completa (Mocha/Chai)
npm run coverage     # solidity-coverage — meta ≥95% em MellowProtocol.sol
npm run gas          # hardhat-gas-reporter
npm run slither       # requer slither-analyzer no PATH (pip install slither-analyzer)
npx hardhat run scripts/medirGasReal.ts   # gás por recibo, cenário a cenário (regras do Hardhat)
REGRAS=chicago npx hardhat run scripts/medirGasReal.ts   # o mesmo com as regras de gás da Polygon
OWLRACLE_API_KEY=... python gas.py        # P_gas (a chave nunca vai para o repositório)
```

### Fork da Polygon PoS

Com `FORK=1`, a rede local do Hardhat passa a ser uma bifurcação da Polygon PoS no bloco 99 300 000 (outro bloco com `FORK_BLOCK`). `POLYGON_RPC_URL` precisa servir estado histórico (Alchemy, Infura ou um RPC público com dados de arquivo); guarde-a no `.env`, que não vai para o repositório.

```bash
set -a; source .env; set +a
FORK=1 TOKEN=todos REGRAS=chicago npx hardhat run scripts/medirGasReal.ts   # comparação de tokens (scripts/out/comparacaoTokens_chicago.json)
FORK=1 npx hardhat run scripts/testeH3Fork.ts                # H3 com USDC e BRZ (scripts/out/testeH3Fork.json)
FORK=1 npx hardhat run scripts/inspecionarTokens.ts          # controles dos tokens (scripts/out/inspecaoTokens.json)
```

### Outras redes e comparação com o Kleros

`REDE` escolhe a rede do fork: `polygon` (padrão), `ethereum`, `arbitrum`, `optimism` ou `base`, com a URL em `<REDE>_RPC_URL` (por exemplo, `ARBITRUM_RPC_URL`). Os blocos padrão são do mesmo instante (19/12/2026, 04:45 UTC). Fora da Polygon, o gás do Hardhat já é o da rede, e `REGRAS=chicago` não se aplica.

```bash
FORK=1 REDE=base TOKEN=todos npx hardhat run scripts/medirGasReal.ts   # scripts/out/comparacaoRedes_base.json
FORK=1 REDE=base npx hardhat run scripts/conferirRegrasGas.ts          # scripts/out/conferenciaRegras_base.json
npx hardhat run scripts/precoGasRedes.ts                               # REDES=a,b para escolher; precisa das URLs
FORK=1 REDE=base npx hardhat run scripts/taxaL1.ts                     # arbitrum, optimism ou base
npx hardhat run scripts/custoRedes.ts                                  # junta os resultados (scripts/out/custoRedes.json)
FORK=1 REGRAS=chicago npx hardhat run scripts/compararKleros.ts        # Polygon; scripts/out/comparacaoKleros_chicago.json
```

### Rede de teste Amoy

```bash
npx hardhat run scripts/cicloAmoy.ts                          # referência local
set -a; source .env.amoy; set +a
npx hardhat run scripts/cicloAmoy.ts --network amoy           # MockERC20
AMOY_TOKEN=usdc npx hardhat run scripts/cicloAmoy.ts --network amoy   # USDC de teste da Circle
```

Use somente carteiras de teste, sem fundos reais.

### Regras de gás da Polygon

O Hardhat cobra o gás com a tabela do Ethereum. Desde o hardfork Chicago (PIP-88), a Polygon PoS cobra mais pelo primeiro acesso a cada posição de armazenamento. `scripts/lib/chicago.ts` recalcula o gás com essas regras, e o resultado foi conferido contra a Amoy (ver RELATORIO_EXPERIMENTOS.md, Seção 3.0).

## Correspondência com a dissertação

Este código segue o Capítulo 3 da dissertação (8 estados, 8 eventos, 13 transições definidas, sem `CONCLUIDO_ARBITRAGEM`); os desfechos da arbitragem, inclusive a divisão igual por σ7 em EM_DISPUTA, são registrados por eventos, e não por estados adicionais.

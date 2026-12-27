# MellowProtocol — Documentação Técnica

Este documento descreve o MellowProtocol de ponta a ponta. Ele cobre:

- o problema que o protocolo resolve;
- os requisitos funcionais e não funcionais;
- a metodologia de construção e de verificação;
- o modelo formal que o código implementa e o funcionamento de cada operação;
- os fluxogramas;
- o papel de cada arquivo e de cada contrato.

Ele complementa outros três documentos:

- [MellowProtocol_Regras_e_Roteiro.md](MellowProtocol_Regras_e_Roteiro.md), a especificação normativa;
- [RELATORIO_EXPERIMENTOS.md](RELATORIO_EXPERIMENTOS.md), que traz os resultados medidos e o histórico de revisões;
- [modelo/README.md](modelo/README.md), sobre o modelo temporizado.

Quando houver divergência numérica, o relatório de experimentos prevalece.

Estado descrito: revisão 7 do código (dezembro de 2026). Os contratos são os da revisão 5, com árbitro substituto, divisão igual em EM_DISPUTA e verificação do vetor P no construtor. A revisão 6 acrescenta a comparação de tokens no fork da Polygon, o teste de H3, o recálculo do gás com as regras da Polygon e as execuções na Amoy. A revisão 7 acrescenta a comparação de custo entre cinco redes e a comparação de gás com a custódia arbitrável do Kleros.

---

## Sumário

1. [Visão geral](#1-visão-geral)
2. [Estrutura do repositório](#2-estrutura-do-repositório)
3. [Requisitos funcionais](#3-requisitos-funcionais)
4. [Requisitos não funcionais](#4-requisitos-não-funcionais)
5. [Metodologia](#5-metodologia)
6. [Modelo formal implementado](#6-modelo-formal-implementado)
7. [Como o código funciona](#7-como-o-código-funciona)
8. [Fluxogramas](#8-fluxogramas)
9. [Descrição de cada arquivo e de cada contrato](#9-descrição-de-cada-arquivo-e-de-cada-contrato)
10. [Como executar](#10-como-executar)
11. [Resultados da revisão 7](#11-resultados-da-revisão-7)
12. [Limitações conhecidas](#12-limitações-conhecidas)
13. [Glossário](#13-glossário)

---

## 1. Visão geral

### 1.1 O problema

Em serviços contratados entre partes que não confiam uma na outra, cada lado corre um risco:

- o **contratante** teme pagar e não receber o serviço;
- o **prestador** teme entregar e não ser pago.

A solução tradicional é um intermediário de custódia (*escrow*), que concentra confiança, cobra taxas e pode falhar ou agir de má-fé.

### 1.2 A solução

O MellowProtocol substitui o intermediário por um **contrato inteligente** na rede Polygon PoS, compatível com a EVM. Cada acordo é uma instância própria do contrato, que:

1. registra, na criação, um vetor de parâmetros imutáveis **P**: partes, valor, prazos, escopo e árbitros;
2. recebe o valor `v` em custódia, em um *token* ERC-20 estável;
3. só avança de etapa quando a pessoa certa age no momento certo;
4. libera o valor automaticamente quando uma das partes deixa de agir dentro do prazo;
5. encaminha conflitos a um árbitro principal ou, na falta dele, a um árbitro substituto. Se nenhum dos dois decidir, encerra o acordo com divisão igual do valor.

### 1.3 A ideia central

O comportamento do contrato é uma **Máquina de Estados Finita Determinística (MEFD)** com relógios. Ela foi definida formalmente antes do código, nos Capítulos 2 e 3 da dissertação. O código segue uma **regra de identidade nominal**:

- cada estado da MEFD é um rótulo do `enum EstadoContrato`;
- cada evento é uma função `external` com o mesmo nome;
- cada transição é uma guarda de estado seguida de uma atribuição de estado.

Com isso, as propriedades provadas sobre o modelo podem ser conferidas por inspeção do código:

- S1, integridade do saldo;
- S2, restrição do destinatário;
- L1, vivacidade.

---

## 2. Estrutura do repositório

```
mellowProtocoll/
├── contracts/
│   ├── MellowProtocol.sol                  contrato principal (implementação de referência da MEFD)
│   ├── interfaces/
│   │   └── IArbitration.sol                interface esperada do módulo de arbitragem
│   ├── experimental/
│   │   ├── MellowProtocolClonable.sol      variante clonável (EIP-1167 com argumentos imutáveis)
│   │   └── MellowProtocolCloneFactory.sol  fábrica que valida P e cria os clones
│   ├── comparadores/kleros/                custódia arbitrável do Kleros (cópia, solc 0.4.24), só para comparação de gás
│   └── mocks/                              contratos usados apenas nos testes
│       ├── MockERC20.sol                   token estável simulado
│       ├── FeeOnTransferERC20.sol          token que retém taxa na transferência
│       ├── MaliciousERC20.sol              token que aciona o destinatário durante a transferência
│       └── ReentrancyExploiter.sol         atacante que tenta reentrar no contrato
├── test/
│   ├── fixtures.ts                         implantação padrão e funções auxiliares
│   ├── nominal.test.ts                     caminho nominal σ1 → σ5
│   ├── matrizEstados.test.ts               as 64 células da matriz δ
│   ├── accessControl.test.ts               controle de acesso por ator
│   ├── watchdog.test.ts                    relógios Δt1–Δt4 e divisão igual
│   ├── reentrancy.test.ts                  bloqueio de reentrância
│   ├── dispute.test.ts                     disputa, janelas dos árbitros e validação do construtor
│   ├── fuzzS1.test.ts                      teste de propriedade de S1 contra modelo de referência
│   └── experimental/
│       ├── clonable.test.ts                correção funcional e custo da fábrica
│       └── clonableConformidade.test.ts    a mesma verificação aplicada ao clone
├── scripts/
│   ├── medirGasReal.ts                     gás de cada função e de cada ciclo, por recibo
│   ├── tracoDemonstracao.ts                traço dos seis ciclos de demonstração
│   ├── cicloAmoy.ts                        ciclos executados na rede de teste Polygon Amoy
│   ├── inspecionarTokens.ts                controles administrativos dos tokens reais (fork)
│   ├── testeH3Fork.ts                      premissa H3 com bloqueio e pausa reais (fork)
│   ├── conferirRegrasGas.ts                confere se o Hardhat cobra o gás como a rede do fork
│   ├── precoGasRedes.ts                    preço do gás e tempo de bloco das cinco redes, da própria cadeia
│   ├── taxaL1.ts                           taxa de dados na Ethereum dos rollups, pelos oráculos
│   ├── custoRedes.ts                       custo em reais por rede
│   ├── compararKleros.ts                   gás da custódia do Kleros nos cenários equivalentes
│   ├── lib/
│   │   ├── fork.ts                         funções comuns aos scripts que rodam no fork
│   │   └── chicago.ts                      recálculo do gás com as regras da Polygon (hardfork Chicago)
│   └── out/
│       ├── tracoDemonstracao.json          saída do traço de demonstração
│       ├── comparacaoTokens_chicago.json   gás dos ciclos com MockERC20, USDC, BRZ e BRL1 (regras da Polygon)
│       ├── comparacaoTokens.json           o mesmo, com as regras do Hardhat
│       ├── testeH3Fork.json                cenários de bloqueio e pausa
│       ├── inspecaoTokens.json             controles encontrados em cada token
│       ├── cicloAmoy_mock.json             execução na Amoy com o MockERC20, com os hashes
│       ├── cicloAmoy_usdc.json             execução na Amoy com o USDC de teste, com os hashes
│       ├── cicloLocal_mock.json            referência local do roteiro da Amoy
│       ├── comparacaoRedes_<rede>.json     gás dos ciclos com o USDC na Ethereum, Arbitrum, OP e Base
│       ├── conferenciaRegras_<rede>.json   gás da implantação no Hardhat e na rede, no bloco do fork
│       ├── precoGasRedes.json              preço do gás diário e mediana de 30 dias das cinco redes
│       ├── taxaL1_<rede>.json              taxa de L1 por transação e por dia (Arbitrum, OP e Base)
│       ├── custoRedes.json                 custo em reais por rede
│       ├── comparacaoKleros_chicago.json   gás da custódia do Kleros (regras da Polygon)
│       ├── comparacaoKleros.json           o mesmo, com as regras do Hardhat
│       ├── coingecko_{eth,pol}_2026-10-10.json  cotações arquivadas do ETH e do POL
│       └── owlracle_2026-10-10.json        resposta arquivada da API de preço do gás
├── modelo/
│   ├── mellow_uppaal.xml                   autômato temporizado e consultas para o UPPAAL
│   ├── explorar_discreto.py                exploração exaustiva do mesmo autômato em tempo discreto
│   ├── verifyta_saida.txt                  saída do verificador UPPAAL
│   └── README.md                           instruções e resultados do modelo
├── gas.py                                  mediana de 30 dias do preço do gás e conversão para BRL
├── hardhat.config.ts                       compiladores, redes, gas reporter e TypeChain
├── .solcover.js                            deixa os contratos de comparação fora da cobertura
├── tsconfig.json                           configuração do TypeScript
├── package.json                            dependências e atalhos de comando
├── MellowProtocol_Regras_e_Roteiro.md      especificação de implementação e roteiro de testes
├── RELATORIO_EXPERIMENTOS.md               resultados consolidados e histórico de revisões
├── DOCUMENTACAO_TECNICA.md                 este documento
├── README.md                               apresentação curta e comandos
└── LICENSE                                 Apache 2.0
```

Pastas geradas e ignoradas pelo git: `node_modules`, `artifacts`, `cache`, `typechain-types` (tipos TypeScript gerados a partir dos contratos), `coverage` e os arquivos `.env*` com segredos.

---

## 3. Requisitos funcionais

Cada requisito indica a operação da MEFD correspondente e onde é verificado.

| ID | Requisito | Operação | Verificação |
|---|---|---|---|
| RF01 | Criar um acordo com o vetor P validado | construtor | `dispute.test.ts` (18 casos de rejeição e o caso válido) |
| RF02 | O prestador aceita o acordo | σ1 `aceitar` | `nominal`, `accessControl`, `matrizEstados` |
| RF03 | O contratante deposita `v` em custódia | σ2 `financiar` | `nominal`, `dispute` (token com taxa), `reentrancy` |
| RF04 | O prestador inicia a execução | σ3 `iniciarExecucao` | `nominal`, `accessControl` |
| RF05 | O prestador confirma a entrega e anexa evidências | σ4 `confirmarEntrega` | `nominal`, `accessControl` |
| RF06 | O contratante aprova e libera o pagamento | σ5 `aprovarPagamento` | `nominal`, `reentrancy` |
| RF07 | Uma das partes abre disputa após a entrega | σ6 `abrirDisputa` | `dispute`, `accessControl` |
| RF08 | Qualquer conta aciona o desfecho de um prazo vencido | σ7 `acionarWatchdog` | `watchdog`, `reentrancy` |
| RF09 | Um árbitro decide a disputa dentro da sua janela | σ8 `executarDecisao` | `dispute`, `accessControl`, `reentrancy` |
| RF10 | Sem decisão, a disputa termina em divisão igual | σ7 em EM_DISPUTA | `watchdog`, `dispute`, `reentrancy` |
| RF11 | Toda transição não prevista é rejeitada | todas | `matrizEstados` (51 células ∅) |
| RF12 | Cada operação só é aceita do ator autorizado | todas | `accessControl` |
| RF13 | Cada transição deixa registro público | eventos | `nominal`, `watchdog`, `dispute` |
| RF14 | P, o estado, os instantes dinâmicos e as evidências são consultáveis | funções de leitura | `nominal`, `dispute` |
| RF15 | Variante experimental clonável com a mesma semântica | fábrica e clone | `experimental/*.test.ts` |

### RF01 — Criação do acordo com P validado

O construtor recebe 13 argumentos, nesta ordem:

```
(αc, αp, v, τ_aceite, τ_financ, τ_exec, Δt_insp, CID_spec, token, αa, αa2, Δt5, Δt6)
```

Ele rejeita a implantação nestes casos:

| Condição | Erro |
|---|---|
| αc, αp, αa, αa2 ou `token` igual ao endereço zero | `EnderecoInvalido` |
| αc = αp | `EnderecoInvalido` |
| αa ∈ {αc, αp}, ou αa2 ∈ {αc, αp, αa} | `ArbitroInvalido` |
| v = 0 | `ValorInvalido` |
| fora de t0 < τ_aceite < τ_financ < τ_exec (t0 é o instante da implantação) | `PrazosInvalidos` |
| Δt_insp, Δt5 ou Δt6 igual a zero | `PrazosInvalidos` |

Se nenhuma condição falha, o contrato nasce em **CRIADO**.

### RF02 — Aceite (σ1)

- **Quem chama:** só o prestador.
- **Estado exigido:** CRIADO, que passa a ACEITO.
- **Evento:** `ContratoAceito`.

Ao aceitar, o prestador concorda com todo o vetor P, inclusive os árbitros.

### RF03 — Financiamento (σ2)

- **Quem chama:** só o contratante.
- **Estado exigido:** ACEITO, que passa a FINANCIADO.
- **Pré-requisito:** o contratante precisa ter dado `approve` ao contrato no *token*. O contrato não aceita moeda nativa, e a função não é `payable`.

O contrato transfere `v` com `safeTransferFrom` e confere o saldo antes e depois. Se o crédito efetivo for diferente de `v`, a chamada reverte com `DepositoInvalido` e o estado volta a ACEITO. É o caso de tokens com taxa na transferência ou com *rebase*.

### RF04 — Início da execução (σ3)

- **Quem chama:** só o prestador.
- **Estado exigido:** FINANCIADO, que passa a EM_EXECUCAO.
- **Evento:** `ExecucaoIniciada`.

### RF05 — Confirmação da entrega (σ4)

- **Quem chama:** só o prestador.
- **Estado exigido:** EM_EXECUCAO, que passa a ENTREGUE.

O contrato grava `τ_ent` (o instante do bloco) e a lista de identificadores de conteúdo (CIDs IPFS) das evidências, substituindo uma lista anterior, se houver. Emite `EntregaConfirmada`. A partir de τ_ent começa a contar a janela de inspeção Δt_insp.

### RF06 — Aprovação do pagamento (σ5)

- **Quem chama:** só o contratante.
- **Estado exigido:** ENTREGUE, que passa a CONCLUIDO.

O contrato transfere `v` ao prestador e emite `PagamentoAprovado`.

### RF07 — Abertura de disputa (σ6)

- **Quem chama:** o contratante ou o prestador.
- **Estado exigido:** só ENTREGUE, que passa a EM_DISPUTA.

O contrato grava `τ_disp` e os CIDs da disputa e emite `DisputaAberta`.

O atraso na execução não é tratado por σ6: ele leva a EM_DISPUTA pelo relógio Δt3 (RF08).

### RF08 — Acionamento de prazo (σ7)

`acionarWatchdog()` pode ser chamada por **qualquer conta**. Ela lê o estado corrente e aplica o relógio correspondente:

| Estado | Condição para disparar | Resultado |
|---|---|---|
| CRIADO | t > τ_aceite | CANCELADO, sem movimentar valor |
| ACEITO | t > τ_financ | CANCELADO, sem movimentar valor |
| FINANCIADO ou EM_EXECUCAO | t > τ_exec | EM_DISPUTA; grava τ_disp |
| ENTREGUE | t > τ_ent + Δt_insp | CONCLUIDO; `v` ao prestador |
| EM_DISPUTA | t > τ_disp + Δt5 + Δt6 | CONCLUIDO; divisão igual (RF10) |
| CONCLUIDO ou CANCELADO | — | reverte com `EstadoInvalido` |

Antes do prazo, a chamada reverte com `PrazoNaoExpirado`. O evento `WatchdogAcionado(de, para)` registra cada disparo.

### RF09 — Decisão de arbitragem (σ8)

`executarDecisao(valor)` só é aceita em EM_DISPUTA e só de um dos dois árbitros, cada um na sua janela. As janelas são exclusivas e contadas a partir de τ_disp:

| Ator | Janela | Fora da janela |
|---|---|---|
| αa (principal) | t ≤ τ_disp + Δt5 | `PrazoExpirado` |
| αa2 (substituto) | τ_disp + Δt5 < t ≤ τ_disp + Δt5 + Δt6 | `PrazoNaoExpirado` antes; `PrazoExpirado` depois |
| qualquer outro | — | `NaoAutorizado` |

O contrato exige `valor ≤ v`; caso contrário, reverte com `ValorInvalido`. Ele transfere `valor` ao prestador e `v − valor` ao contratante, omitindo transferências de valor zero, e emite `DisputaResolvida`. O estado vai a CONCLUIDO.

### RF10 — Divisão igual

Se nenhum árbitro decidir até τ_disp + Δt5 + Δt6, qualquer conta pode chamar σ7, que encerra o acordo:

- o prestador recebe ⌊v/2⌋;
- o contratante recebe v − ⌊v/2⌋. Com `v` ímpar, a unidade restante fica com o contratante.

São emitidos, nesta ordem, `WatchdogAcionado(EM_DISPUTA, CONCLUIDO)` e `DisputaResolvida`. A divisão usa a mesma rotina de liquidação de σ8.

### RF11 — Rejeição de transições indefinidas

A matriz δ tem 64 células, 8 estados × 8 eventos:

- 13 definidas;
- 51 indefinidas (∅).

Toda chamada correspondente a uma célula ∅ reverte com `EstadoInvalido`. CONCLUIDO e CANCELADO são absorventes: nenhuma operação sai deles.

### RF12 — Controle de acesso

| Operação | Ator autorizado |
|---|---|
| σ1, σ3, σ4 | prestador |
| σ2, σ5 | contratante |
| σ6 | contratante ou prestador |
| σ7 | qualquer conta |
| σ8 | árbitro principal ou substituto, cada um na sua janela |

Chamadas de outro ator revertem com `NaoAutorizado`, sem alterar estado nem saldo.

### RF13 — Registro por eventos

| Evento | Emitido por |
|---|---|
| `ContratoAceito(prestador)` | σ1 |
| `ContratoFinanciado(contratante, valor)` | σ2 |
| `ExecucaoIniciada(prestador)` | σ3 |
| `EntregaConfirmada(prestador, tauEnt, cids)` | σ4 |
| `PagamentoAprovado(contratante, prestador, valor)` | σ5 e σ7 em ENTREGUE |
| `DisputaAberta(autor, cids)` | σ6 |
| `WatchdogAcionado(de, para)` | σ7, em todos os ramos |
| `ContratoCancelado()` | σ7 em CRIADO e em ACEITO |
| `DisputaResolvida(contratante, prestador, valorLiberado)` | σ8 e σ7 em EM_DISPUTA |

### RF14 — Consulta pública

Todos os parâmetros de P têm leitura pública:

- `contratante`, `prestador`, `v`;
- `tauAceite`, `tauFinanc`, `tauExec`, `deltaTInsp`;
- `cidSpec`, `token`;
- `arbitragem`, `arbitragemSubstituta`, `deltaT5`, `deltaT6`.

O estado dinâmico também é público: `estado`, `tauEnt` e `tauDisp`. As listas de evidências são lidas por `cidsEntrega()` e `cidsDisputa()`.

### RF15 — Variante clonável

A fábrica `MellowProtocolCloneFactory` valida P com as mesmas regras do construtor e cria clones mínimos (EIP-1167). Cada clone carrega o próprio P anexado ao bytecode, e todos executam a mesma semântica do contrato principal. A variante existe para medir a economia de implantação; a implementação de referência continua sendo `MellowProtocol.sol`.

---

## 4. Requisitos não funcionais

| ID | Categoria | Requisito | Como é atendido | Evidência |
|---|---|---|---|---|
| RNF01 | Corretude | **S1, integridade do saldo:** o saldo custodiado é sempre `v` nos estados de custódia ativa e 0 nos demais | Uma única entrada (σ2, com verificação de diferencial) e saídas que transferem exatamente o custodiado | Inspeção, `fuzzS1` (10 sementes), UPPAAL |
| RNF02 | Corretude | **S2, restrição do destinatário:** só αc e αp recebem valor, e a liquidação ocorre no máximo uma vez | Nenhuma função recebe endereço de destino; CONCLUIDO é absorvente | Inspeção, `fuzzS1`, UPPAAL |
| RNF03 | Vivacidade | **L1:** toda execução chega a CONCLUIDO ou CANCELADO até T_max | Todo estado transiente tem um prazo que habilita σ7, inclusive EM_DISPUTA | UPPAAL (13 consultas), `explorar_discreto.py` |
| RNF04 | Determinismo | Em cada instante há no máximo um caminho de liquidação de uma disputa | Janelas exclusivas dos árbitros e da divisão igual | `dispute` (fronteiras ao segundo) |
| RNF05 | Segurança | Imunidade a reentrância nas funções que movimentam fundos | `nonReentrant` e ordem checks-effects-interactions | `reentrancy` (6 cenários) |
| RNF06 | Interoperabilidade | Compatibilidade com tokens ERC-20 que não retornam `bool`, e rejeição de tokens que não creditam `v` | `SafeERC20` e verificação de diferencial de saldo | `dispute` (token com taxa) |
| RNF07 | Robustez | Nenhum valor de P pode travar o contrato por estouro aritmético | Solidity 0.8 com aritmética verificada; prazos comparados pelo tempo decorrido, sem somas | `dispute` (Δ próximos do máximo de `uint256`) |
| RNF08 | Rastreabilidade | Identidade nominal entre especificação e código | Mesmos nomes de estados, eventos e funções; uma guarda por célula de δ | Inspeção; Seção 6 do roteiro |
| RNF09 | Custo | Ciclo completo ≤ 1,5% de R$ 200,00 (R$ 3,00) | Armazenamento mínimo, erros customizados, otimizador | `medirGasReal.ts` (com as regras de gás da Polygon), `gas.py`, Amoy |
| RNF10 | Qualidade | Cobertura ≥ 95% das arestas de δ | Matriz exercida célula a célula; cobertura de código | 64/64 células; 100% de código |
| RNF11 | Segurança | Nenhum alerta de severidade Alta ou Média no Slither | Correção ou justificativa de cada achado | Slither 0.11.6: 12 achados Baixa/Informacional |
| RNF12 | Reprodutibilidade | Todo resultado pode ser refeito | Compilador fixo (0.8.20), sementes fixas, scripts versionados e dados arquivados | `scripts/`, `modelo/`, `scripts/out/` |
| RNF13 | Segurança operacional | Nenhum segredo no repositório | Chaves lidas de variáveis de ambiente; `.env*` ignorados | `.gitignore`, `gas.py`, `hardhat.config.ts` |
| RNF14 | Eficiência | Reversões baratas e identificáveis | Erros customizados (`error X()`) em vez de mensagens de texto | Contratos |
| RNF15 | Integridade | P não muda depois da criação | Variáveis `immutable`; `cidSpec` sem função de escrita; no clone, P fica no bytecode | Inspeção |

As premissas sob as quais L1 vale estão na Seção 6.4.

---

## 5. Metodologia

### 5.1 Enquadramento

O trabalho segue a *Design Science Research* (DSR):

1. **Problema:** custódia sem intermediário em serviços entre partes que não se conhecem.
2. **Objetivos:** os quatro critérios de sucesso (Seção 5.4).
3. **Projeto e desenvolvimento:** o artefato é a MEFD formal e a sua implementação.
4. **Demonstração:** `tracoDemonstracao.ts`.
5. **Avaliação:** testes, verificação de modelo, gás e auditoria estática.
6. **Comunicação:** dissertação, relatório e esta documentação.

### 5.2 Da especificação ao código

```mermaid
flowchart LR
    A["Cap. 2 e 3: MEFD formal<br/>S, Σ, δ, C, P, F"] --> B["Roteiro de implementação<br/>(MellowProtocol_Regras_e_Roteiro.md)"]
    B --> C["Código Solidity<br/>identidade nominal"]
    A --> D["Modelo temporizado<br/>UPPAAL"]
    A --> E["Modelo de referência<br/>do fuzzing"]
    C --> F["Testes unitários<br/>e matriz δ"]
    C --> G["Fuzzing de S1<br/>contra o modelo"]
    E --> G
    C --> H["Mutação manual"]
    D --> I["verifyta e<br/>exploração discreta"]
    C --> J["Slither"]
    C --> K["Gás por recibo<br/>e conversão para BRL"]
    F --> L["Relatório de experimentos"]
    G --> L
    H --> L
    I --> L
    J --> L
    K --> L
```

1. **Especificação formal.** O Capítulo 3 define a MEFD M = (S, Σ, δ, s0, F), estendida com relógios C e com o vetor de parâmetros P, e prova S1, S2 e L1 sobre ela.
2. **Roteiro normativo.** `MellowProtocol_Regras_e_Roteiro.md` traduz o modelo em regras de implementação: tipos, ordem do `enum`, assinaturas, matriz δ, relógios e erros.
3. **Implementação por identidade nominal.** Cada estado vira um rótulo do `enum`, e cada evento uma função `external` de mesmo nome. Cada célula definida da matriz vira uma guarda de estado (`emEstado`) seguida de `estado = Y`. As células ∅ não recebem guarda habilitada, e por isso revertem.
4. **Verificação em camadas.** Nenhuma técnica isolada basta, e cada uma cobre uma lacuna das outras:
- **testes unitários** de cada transição, relógio, ator, fronteira de tempo e caso de borda;
- **matriz δ exaustiva:** as 64 células, geradas a partir da declaração da matriz;
- **teste de propriedade** (*fuzzing* com semente fixa): sequências aleatórias de chamadas e de avanços de relógio, comparadas passo a passo com um **modelo de referência escrito a partir da especificação**, e não do código;
- **mutação manual:** alterações deliberadas no contrato para confirmar que os testes as detectam;
- **verificação de modelo:** o autômato temporizado no UPPAAL verifica S1, S2 e L1 sobre todas as trajetórias, e um explorador discreto em Python confere o modelo de forma independente;
- **auditoria estática** com o Slither.
5. **Medição de custo.** O gás é medido por recibo de transação, ciclo a ciclo, e convertido para reais pela mediana de 30 dias do preço do gás na Polygon, pela cotação do POL e pela PTAX.
6. **Consolidação.** Os resultados e cada revisão ficam no relatório de experimentos.

### 5.3 Ciclo de revisão

Cada mudança no contrato percorre o mesmo ciclo:

1. ajustar a especificação no roteiro;
2. alterar o código;
3. adaptar os testes existentes e acrescentar os novos;
4. rodar a suíte completa, a cobertura, o *fuzzing* nas dez sementes e as mutações;
5. atualizar o modelo e verificá-lo;
6. medir o gás;
7. rodar o Slither;
8. registrar no relatório.

A revisão 5 seguiu esse ciclo.

### 5.4 Critérios de sucesso (conjuntivos)

| # | Critério |
|---|---|
| 1 | S1, S2 e L1 verificáveis por inspeção do código, fiéis ao mapeamento da especificação |
| 2 | Cobertura ≥ 95% das arestas de δ |
| 3 | Custo do ciclo completo ≤ 1,5% de R$ 200,00 |
| 4 | Nenhum alerta Alto ou Médio no Slither |

---

## 6. Modelo formal implementado

### 6.1 Vetor de parâmetros P

```
P = ⟨ αc, αp, v, τ_aceite, τ_financ, τ_exec, Δt_insp, CID_spec, αa, αa2, Δt5, Δt6 ⟩
```

| Símbolo | Código | Significado |
|---|---|---|
| αc | `contratante` | quem contrata e deposita |
| αp | `prestador` | quem executa e recebe |
| v | `v` | valor, em unidades mínimas do *token* |
| τ_aceite, τ_financ, τ_exec | `tauAceite`, `tauFinanc`, `tauExec` | prazos absolutos (timestamps Unix) |
| Δt_insp | `deltaTInsp` | janela de inspeção, relativa a τ_ent |
| CID_spec | `cidSpec` | CID IPFS do documento de escopo |
| αa | `arbitragem` | árbitro principal |
| αa2 | `arbitragemSubstituta` | árbitro substituto |
| Δt5 | `deltaT5` | janela do principal, relativa a τ_disp |
| Δt6 | `deltaT6` | janela do substituto, relativa a τ_disp + Δt5 |

O endereço do `token` de custódia é um parâmetro adicional de implementação, fora de P.

### 6.2 Estados S, eventos Σ e estados finais F

- **S** = {CRIADO, ACEITO, FINANCIADO, EM_EXECUCAO, ENTREGUE, EM_DISPUTA, CONCLUIDO, CANCELADO}, na ordem do `enum`, de 0 a 7.
- **Σ** = {σ1 `aceitar`, σ2 `financiar`, σ3 `iniciarExecucao`, σ4 `confirmarEntrega`, σ5 `aprovarPagamento`, σ6 `abrirDisputa`, σ7 `acionarWatchdog`, σ8 `executarDecisao`}.
- **s0** = CRIADO; **F** = {CONCLUIDO, CANCELADO}, os estados absorventes.

### 6.3 Função de transição δ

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

As células com σ7 só são habilitadas depois do prazo do estado. As células com σ8 só são habilitadas na janela do árbitro que chama.

### 6.4 Relógios C e propriedades

| Relógio | Estado ativo | Dispara quando | Referência de tempo |
|---|---|---|---|
| Δt1 | CRIADO | t > τ_aceite | absoluta (P) |
| Δt2 | ACEITO | t > τ_financ | absoluta (P) |
| Δt3 | FINANCIADO, EM_EXECUCAO | t > τ_exec | absoluta (P) |
| Δt4 | ENTREGUE | t > τ_ent + Δt_insp | τ_ent, gravado em σ4 |
| Δt5 + Δt6 | EM_DISPUTA | t > τ_disp + Δt5 + Δt6 | τ_disp, gravado em σ6 ou em σ7 (Δt3) |

**Propriedades.**

- **S1, integridade do saldo.** Para toda execução ρ, o saldo acumulado B(ρ) é igual a 𝓕(s): `v` em FINANCIADO, EM_EXECUCAO, ENTREGUE e EM_DISPUTA, e 0 nos demais estados.
- **S2, restrição do destinatário.** Só αc e αp recebem valor, há no máximo uma liquidação, e a soma liquidada é exatamente `v`.
- **L1, vivacidade condicional.** Toda execução alcança F até `T_max = (τ_exec − t0) + Δt_insp + Δt5 + Δt6 + 3ε`. Isso vale sob duas premissas:
- **H2:** σ7 é incluído em até ε após cada prazo, porque alguma conta o aciona;
- **H3:** as transferências do *token* às partes não revertem.

Desde a revisão 5, L1 não depende da resposta dos árbitros.

---

## 7. Como o código funciona

### 7.1 Arquitetura

```mermaid
flowchart TB
    subgraph Atores
        C["Contratante αc"]
        P["Prestador αp"]
        A1["Árbitro principal αa"]
        A2["Árbitro substituto αa2"]
        X["Qualquer conta"]
    end
    M["MellowProtocol<br/>(uma instância por acordo)"]
    T["Token ERC-20 estável<br/>(custódia de v)"]
    IPFS["IPFS<br/>(escopo e evidências, por CID)"]
    C -- "σ2 financiar, σ5, σ6" --> M
    P -- "σ1, σ3, σ4, σ6" --> M
    A1 -- "σ8 na sua janela" --> M
    A2 -- "σ8 na sua janela" --> M
    X -- "σ7 acionarWatchdog" --> M
    M -- "transferFrom (entrada de v)" --> T
    M -- "transfer (saída a αc e αp)" --> T
    M -. "guarda apenas os CIDs" .-> IPFS
```

O contrato não guarda documentos, apenas CIDs: o escopo em `cidSpec`, as evidências de entrega e as de disputa. Os arquivos ficam no IPFS, e o CID garante a integridade do conteúdo. O valor nunca é moeda nativa: o contrato só movimenta o *token* configurado.

### 7.2 Anatomia de uma operação

Toda função de Σ passa pelas mesmas camadas, nesta ordem:

1. **`nonReentrant`**, nas funções que movimentam fundos: σ2, σ5, σ7 e σ8.
2. **Guarda de ator**: `apenasContratante`, `apenasPrestador`, `apenasContratanteOuPrestador` ou `apenasArbitros`. Falha com `NaoAutorizado`.
3. **Guarda de estado**: `emEstado(X)`, que implementa a célula de δ. Falha com `EstadoInvalido`.
4. **Guardas de tempo e de valor**, no corpo: prazos, janelas e `valor ≤ v`.
5. **Efeitos**: gravação do novo estado, dos instantes τ_ent e τ_disp e das evidências, e emissão do evento.
6. **Interações**: chamadas ao *token*, sempre por último (checks-effects-interactions).

Como todas as verificações ocorrem antes de qualquer transferência, uma reversão em qualquer etapa desfaz a transação inteira, e o estado e o saldo ficam intactos.

Em σ7 não há guarda de ator nem `emEstado`: a função despacha pelo estado corrente. No clone, a guarda de estado vem antes da guarda de ator (Seção 9.3).

### 7.3 Tratamento do tempo

- **Prazos absolutos** (τ_aceite, τ_financ, τ_exec) são timestamps definidos na criação e comparados diretamente com `block.timestamp`.
- **Prazos relativos** (Δt_insp, Δt5, Δt6) contam a partir de instantes gravados durante a execução: τ_ent em σ4 e τ_disp em σ6 ou σ7 (Δt3).
- As guardas relativas comparam o **tempo decorrido** (`block.timestamp − τ_ent` ou `block.timestamp − τ_disp`) com os intervalos, sem somar prazos. Como τ_ent e τ_disp nunca são maiores que o instante atual, a subtração não estoura, e nenhum valor de Δ trava o contrato.
- Todas as guardas seguem a convenção `t > prazo` para disparar e `t ≤ prazo` para "ainda não". Assim, os intervalos encadeados não se sobrepõem nem deixam lacunas.
- As operações das partes (σ1 a σ6) não verificam prazo. Depois do vencimento, tanto a operação da parte quanto σ7 ficam habilitadas, e prevalece a que for incluída primeiro em um bloco. Esse é o comportamento modelado no Capítulo 3, e a premissa H2 limita a duração dessa disputa de ordem.

### 7.4 Liquidação

Há três rotinas de saída de fundos, e todas gravam o estado final antes de transferir:

| Situação | Prestador recebe | Contratante recebe |
|---|---|---|
| σ5, ou σ7 em ENTREGUE | `v` | 0 |
| σ8 com `valor` | `valor` | `v − valor` |
| σ7 em EM_DISPUTA | ⌊v/2⌋ | v − ⌊v/2⌋ |

σ8 e a divisão igual chamam a mesma função privada, `_liquidarDisputa(valorAoPrestador)`, que omite transferências de valor zero. A soma é sempre `v`, e o saldo final do contrato é zero.

### 7.5 Erros

| Erro | Quando ocorre |
|---|---|
| `EstadoInvalido` | operação não definida para o estado corrente (célula ∅) ou σ7 em estado absorvente |
| `NaoAutorizado` | chamador não é o ator autorizado |
| `DepositoInvalido` | σ2 creditou ao contrato valor diferente de `v` |
| `PrazoNaoExpirado` | σ7 antes do prazo, ou árbitro substituto antes da sua janela |
| `PrazoExpirado` | árbitro depois da sua janela |
| `ValorInvalido` | σ8 com `valor > v`, ou criação com `v = 0` |
| `EnderecoInvalido` | criação com endereço zero ou com αc = αp |
| `ArbitroInvalido` | criação com árbitro igual a uma parte, ou com os dois árbitros iguais |
| `PrazosInvalidos` | criação com prazos fora de ordem, τ_aceite no passado ou Δ nulo |

---

## 8. Fluxogramas

### 8.1 Diagrama de estados

```mermaid
stateDiagram-v2
    [*] --> CRIADO: implantação com P validado
    CRIADO --> ACEITO: σ1 aceitar (αp)
    CRIADO --> CANCELADO: σ7 após τ_aceite
    ACEITO --> FINANCIADO: σ2 financiar (αc), entra v
    ACEITO --> CANCELADO: σ7 após τ_financ
    FINANCIADO --> EM_EXECUCAO: σ3 iniciarExecucao (αp)
    FINANCIADO --> EM_DISPUTA: σ7 após τ_exec
    EM_EXECUCAO --> ENTREGUE: σ4 confirmarEntrega (αp)
    EM_EXECUCAO --> EM_DISPUTA: σ7 após τ_exec
    ENTREGUE --> CONCLUIDO: σ5 aprovarPagamento (αc), v a αp
    ENTREGUE --> EM_DISPUTA: σ6 abrirDisputa (αc ou αp)
    ENTREGUE --> CONCLUIDO: σ7 após τ_ent + Δt_insp, v a αp
    EM_DISPUTA --> CONCLUIDO: σ8 executarDecisao (αa ou αa2)
    EM_DISPUTA --> CONCLUIDO: σ7 após τ_disp + Δt5 + Δt6, divisão igual
    CONCLUIDO --> [*]
    CANCELADO --> [*]
```

### 8.2 Fluxograma do ciclo de vida

```mermaid
flowchart TD
    I(["Contratante define P e implanta o contrato"]) --> V{"P válido?"}
    V -- não --> R0["Implantação revertida<br/>EnderecoInvalido, ArbitroInvalido,<br/>ValorInvalido ou PrazosInvalidos"]
    V -- sim --> CR["CRIADO"]
    CR --> Q1{"Prestador aceita<br/>antes de σ7?"}
    Q1 -- "sim (σ1)" --> AC["ACEITO"]
    Q1 -- "não, e t > τ_aceite (σ7)" --> CA["CANCELADO<br/>nenhum valor movimentado"]
    AC --> Q2{"Contratante deposita v<br/>antes de σ7?"}
    Q2 -- "sim (σ2)" --> FI["FINANCIADO<br/>v em custódia"]
    Q2 -- "não, e t > τ_financ (σ7)" --> CA
    FI --> Q3{"Prestador inicia<br/>antes de τ_exec?"}
    Q3 -- "sim (σ3)" --> EX["EM_EXECUCAO"]
    Q3 -- "não, e t > τ_exec (σ7)" --> DI["EM_DISPUTA<br/>grava τ_disp"]
    EX --> Q4{"Prestador confirma a entrega<br/>antes de τ_exec?"}
    Q4 -- "sim (σ4), grava τ_ent" --> EN["ENTREGUE"]
    Q4 -- "não, e t > τ_exec (σ7)" --> DI
    EN --> Q5{"O que acontece na<br/>janela de inspeção?"}
    Q5 -- "contratante aprova (σ5)" --> CO["CONCLUIDO"]
    Q5 -- "uma parte contesta (σ6)" --> DI
    Q5 -- "ninguém age e t > τ_ent + Δt_insp (σ7)" --> CO
    DI --> Q6{"Quem decide?"}
    Q6 -- "αa, até τ_disp + Δt5 (σ8)" --> CO
    Q6 -- "αa2, até τ_disp + Δt5 + Δt6 (σ8)" --> CO
    Q6 -- "ninguém, e t > τ_disp + Δt5 + Δt6 (σ7)" --> CO
    CO --> FIM(["Saldo do contrato = 0"])
    CA --> FIM2(["Saldo do contrato = 0"])
```

### 8.3 Fluxograma de `acionarWatchdog()` (σ7)

```mermaid
flowchart TD
    S(["acionarWatchdog() — qualquer conta"]) --> L["lê o estado corrente"]
    L --> E1{"CRIADO?"}
    E1 -- sim --> T1{"t > τ_aceite?"}
    T1 -- não --> RN["reverte: PrazoNaoExpirado"]
    T1 -- sim --> K1["estado = CANCELADO<br/>WatchdogAcionado, ContratoCancelado"]
    E1 -- não --> E2{"ACEITO?"}
    E2 -- sim --> T2{"t > τ_financ?"}
    T2 -- não --> RN
    T2 -- sim --> K1
    E2 -- não --> E3{"FINANCIADO ou<br/>EM_EXECUCAO?"}
    E3 -- sim --> T3{"t > τ_exec?"}
    T3 -- não --> RN
    T3 -- sim --> K3["τ_disp = t<br/>estado = EM_DISPUTA<br/>WatchdogAcionado"]
    E3 -- não --> E4{"ENTREGUE?"}
    E4 -- sim --> T4{"t − τ_ent > Δt_insp?"}
    T4 -- não --> RN
    T4 -- sim --> K4["estado = CONCLUIDO<br/>WatchdogAcionado, PagamentoAprovado<br/>transfere v a αp"]
    E4 -- não --> E5{"EM_DISPUTA?"}
    E5 -- sim --> T5{"t − τ_disp > Δt5 + Δt6?<br/>(avaliado sem somar prazos)"}
    T5 -- não --> RN
    T5 -- sim --> K5["WatchdogAcionado<br/>_liquidarDisputa(⌊v/2⌋)"]
    E5 -- "não (CONCLUIDO ou CANCELADO)" --> RE["reverte: EstadoInvalido"]
```

### 8.4 Fluxograma de `executarDecisao(valor)` (σ8)

```mermaid
flowchart TD
    S(["executarDecisao(valor)"]) --> G0["nonReentrant"]
    G0 --> G1{"chamador é αa ou αa2?"}
    G1 -- não --> R1["reverte: NaoAutorizado"]
    G1 -- sim --> G2{"estado = EM_DISPUTA?"}
    G2 -- não --> R2["reverte: EstadoInvalido"]
    G2 -- sim --> D["decorrido = t − τ_disp"]
    D --> W{"chamador?"}
    W -- "αa" --> WA{"decorrido ≤ Δt5?"}
    WA -- não --> R3["reverte: PrazoExpirado"]
    W -- "αa2" --> WB{"decorrido > Δt5?"}
    WB -- não --> R4["reverte: PrazoNaoExpirado"]
    WB -- sim --> WC{"decorrido − Δt5 ≤ Δt6?"}
    WC -- não --> R3
    WA -- sim --> VV{"valor ≤ v?"}
    WC -- sim --> VV
    VV -- não --> R5["reverte: ValorInvalido"]
    VV -- sim --> LQ["_liquidarDisputa(valor)"]
    LQ --> L1["estado = CONCLUIDO<br/>DisputaResolvida"]
    L1 --> L2["se valor > 0: transfere valor a αp"]
    L2 --> L3["se v − valor > 0: transfere v − valor a αc"]
```

### 8.5 Fluxograma de `financiar()` (σ2)

```mermaid
flowchart TD
    S(["financiar()"]) --> G0["nonReentrant"]
    G0 --> G1{"chamador = αc?"}
    G1 -- não --> R1["reverte: NaoAutorizado"]
    G1 -- sim --> G2{"estado = ACEITO?"}
    G2 -- não --> R2["reverte: EstadoInvalido"]
    G2 -- sim --> E["estado = FINANCIADO<br/>ContratoFinanciado"]
    E --> B0["saldoAntes = saldo do contrato"]
    B0 --> TF["safeTransferFrom(αc → contrato, v)<br/>exige approve prévio"]
    TF --> B1["saldoDepois = saldo do contrato"]
    B1 --> CK{"saldoDepois − saldoAntes = v?"}
    CK -- não --> R3["reverte: DepositoInvalido<br/>(estado volta a ACEITO)"]
    CK -- sim --> OK(["FINANCIADO, v em custódia"])
```

### 8.6 Linha do tempo de EM_DISPUTA

```
τ_disp ──────────── τ_disp+Δt5 ─────────────── τ_disp+Δt5+Δt6 ──────────►
só αa (σ8)           │   só αa2 (σ8)            │  qualquer conta: σ7 → divisão igual
t ≤ τ_disp+Δt5       │   τ_disp+Δt5 < t ≤ …+Δt6 │  t > τ_disp+Δt5+Δt6
```

### 8.7 Sequência do caminho nominal

```mermaid
sequenceDiagram
    participant C as Contratante (αc)
    participant P as Prestador (αp)
    participant M as MellowProtocol
    participant T as Token ERC-20
    C->>M: implantação com P (estado CRIADO)
    P->>M: σ1 aceitar()
    C->>T: approve(M, v)
    C->>M: σ2 financiar()
    M->>T: transferFrom(αc, M, v)
    M-->>M: confere saldoDepois − saldoAntes = v
    P->>M: σ3 iniciarExecucao()
    P->>M: σ4 confirmarEntrega([CIDs]) e grava τ_ent
    C->>M: σ5 aprovarPagamento()
    M->>T: transfer(αp, v)
    Note over M: CONCLUIDO, saldo do contrato = 0
```

---

## 9. Descrição de cada arquivo e de cada contrato

Em Solidity, o papel de "classe" é exercido pelo **contrato**: ele agrupa estado (variáveis), comportamento (funções), modificadores, eventos e erros. As interfaces equivalem às interfaces de outras linguagens. Nos testes e scripts em TypeScript não há classes próprias; há funções, suítes (`describe`) e casos de teste (`it`).

### 9.1 `contracts/MellowProtocol.sol` — contrato `MellowProtocol`

Implementação de referência. Herda `ReentrancyGuard` (OpenZeppelin) e implementa `IArbitration`. Usa `SafeERC20` para todas as chamadas ao *token*.

**Tipos**

- `enum EstadoContrato`: os 8 estados de S, na ordem da especificação.

**Armazenamento imutável (vetor P e token)**

- `contratante`, `prestador`, `v`, `tauAceite`, `tauFinanc`, `tauExec`, `deltaTInsp`;
- `token`, `arbitragem`, `arbitragemSubstituta`, `deltaT5`, `deltaT6`;
- `cidSpec`, que é `string`: como Solidity não permite `immutable` em tipos dinâmicos, a imutabilidade é garantida pela ausência de função de escrita.

**Armazenamento dinâmico**

- `estado`: estado corrente;
- `tauEnt`: instante de σ4;
- `tauDisp`: instante da entrada em EM_DISPUTA;
- `_cidsEntrega`, `_cidsDisputa`: evidências.

**Modificadores**

| Modificador | Verifica |
|---|---|
| `emEstado(X)` | `estado == X`; senão `EstadoInvalido` |
| `apenasContratante` | chamador = αc |
| `apenasPrestador` | chamador = αp |
| `apenasContratanteOuPrestador` | chamador ∈ {αc, αp} |
| `apenasArbitros` | chamador ∈ {αa, αa2} |

**Funções**

| Função | Visibilidade | Descrição |
|---|---|---|
| `constructor(...)` | — | valida P (RF01) e registra os imutáveis; estado inicial CRIADO |
| `aceitar()` | external | σ1 |
| `financiar()` | external, `nonReentrant` | σ2, com verificação de diferencial de saldo |
| `iniciarExecucao()` | external | σ3 |
| `confirmarEntrega(string[] cids)` | external | σ4; grava τ_ent e as evidências |
| `aprovarPagamento()` | external, `nonReentrant` | σ5; `v` ao prestador |
| `abrirDisputa(string[] cids)` | external | σ6; grava τ_disp e as evidências |
| `acionarWatchdog()` | external, `nonReentrant` | σ7; despacha os 5 relógios |
| `executarDecisao(uint256 valor)` | external, `nonReentrant` | σ8; janelas dos árbitros |
| `_liquidarDisputa(uint256)` | private | liquidação comum a σ8 e à divisão igual |
| `cidsEntrega()`, `cidsDisputa()` | external view | leitura das evidências |

### 9.2 `contracts/interfaces/IArbitration.sol` — interface `IArbitration`

Declara `executarDecisao(uint256 valor)`, a superfície que um módulo de arbitragem externo usa. O MellowProtocol trata o árbitro como caixa-preta: pode ser uma pessoa, uma câmara ou outro contrato, desde que chame essa função do endereço registrado em P e dentro da janela.

### 9.3 `contracts/experimental/MellowProtocolClonable.sol` — contrato `MellowProtocolClonable`

Variante da implementação para clones mínimos (EIP-1167). Ela existe porque variáveis `immutable` ficam gravadas no bytecode da implementação, e todos os clones as compartilhariam. Diferenças em relação ao contrato principal:

- **P não é `immutable`.** Ele é codificado com `abi.encode` e anexado ao bytecode de cada clone por `Clones.cloneWithImmutableArgs`. A função `parametros()` o decodifica a cada chamada, com `Clones.fetchCloneArgs(address(this))`, e devolve uma `struct ParametrosP` com os 13 campos.
- **Sem construtor de validação.** A validação de P é feita pela fábrica antes de criar o clone.
- **Ordem das guardas.** A guarda de estado (`emEstado`) vem antes da guarda de ator, que fica no corpo da função junto com as janelas. A semântica de δ e das janelas é a mesma do contrato principal.
- **Mesma interface.** Estados, eventos, erros e assinaturas de Σ são os mesmos, para que a comparação de gás seja direta.
- **Estado em cada clone.** O estado dinâmico (`estado`, `tauEnt`, `tauDisp` e evidências) vive no armazenamento de cada clone.

### 9.4 `contracts/experimental/MellowProtocolCloneFactory.sol` — contrato `MellowProtocolCloneFactory`

- `constructor()`: implanta uma única vez a implementação `MellowProtocolClonable` e guarda o endereço em `implementacao`.
- `criarInstancia(...)`: recebe os mesmos 13 argumentos do construtor do contrato principal e aplica as mesmas validações, com os erros `EnderecoInvalido`, `ArbitroInvalido`, `ValorInvalido` e `PrazosInvalidos`. Em seguida, codifica P e cria o clone, emitindo `InstanciaCriada(instancia, true)`.
- `criarInstanciaNaiveSemArgumentos()`: cria um clone sem argumentos, que **não funciona**. Existe só como referência do custo mínimo de um clone EIP-1167.

### 9.5 `contracts/mocks/` — contratos de teste

| Contrato | Papel |
|---|---|
| `MockERC20` | ERC-20 com `mint` livre e casas decimais configuráveis; simula o token estável de custódia |
| `FeeOnTransferERC20` | ERC-20 que retém e queima uma taxa (em pontos-base) em cada transferência; prova que σ2 rejeita depósito incompleto (`DepositoInvalido`) |
| `MaliciousERC20` | ERC-20 que, ao transferir de ou para um endereço "gatilho", chama esse endereço no meio da transferência; simula ganchos à semelhança do ERC-777 |
| `ReentrancyExploiter` | atacante: age como parte (`executar`) e, quando acionado pelo gatilho (`fallback`), tenta reentrar no MellowProtocol com o calldata configurado (`configurarAtaque`); registra `tentouReentrar` e `reentradaBemSucedida` |

Nenhum desses contratos deve ser usado em produção.

### 9.6 `test/` — suítes de teste

Todas usam Mocha, Chai e os auxiliares de rede do Hardhat (`loadFixture`, `time.increaseTo` e `time.setNextBlockTimestamp`, que posiciona o bloco no segundo exato de uma fronteira).

| Arquivo | Testes | O que verifica |
|---|---:|---|
| `fixtures.ts` | — | Base comum: `parametrosPadrao` monta P com prazos padrão (τ_aceite +3 d, τ_financ +6 d, τ_exec +20 d, Δt_insp 5 d, Δt5 7 d, Δt6 4 d), com campos sobrescrevíveis; `argumentosConstrutor` e `implantar` implantam a partir de P; `deployMellowProtocolFixture` devolve contrato, token, atores e prazos; `avancarAteEmExecucao`, `avancarAteEntregue`, `avancarAteEmDisputa` e `avancarAteConcluido` levam o contrato a estados profundos |
| `nominal.test.ts` | 7 | Registro de P, cada passo σ1–σ5 com evento e saldo, e saldo final zero |
| `matrizEstados.test.ts` | 52 | As 51 células ∅ revertendo com `EstadoInvalido`, e uma meta-verificação de que a enumeração cobre 64 células (13 + 51) |
| `accessControl.test.ts` | 11 | Cada função chamada por ator errado, janelas dos árbitros, e saldo inalterado após reversão |
| `watchdog.test.ts` | 17 | Δt1–Δt4 antes e depois do prazo; divisão igual na fronteira exata, ordem dos eventos, `v` ímpar e entrada por Δt3; estados absorventes |
| `reentrancy.test.ts` | 6 | Reentrada bloqueada em σ5, σ7 (Δt4), σ8, σ7 (divisão igual) e em σ2 (duas variantes com gancho do remetente) |
| `dispute.test.ts` | 34 | σ6 e σ8 (parcial, integral e valor inválido), depósito com token com taxa, fronteiras das janelas ao segundo, τ_disp na inexecução, prazos enormes sem travamento, e 18 casos de validação do construtor |
| `fuzzS1.test.ts` | 1 | 300 campanhas × 20 passos com semente fixa, comparadas a cada passo com o modelo de referência |
| `experimental/clonable.test.ts` | 3 | Ciclo nominal sobre o clone, independência de P entre clones e custo de criação |
| `experimental/clonableConformidade.test.ts` | 79 | Matriz δ, 13 transições, janelas, prazo enorme, acesso, validação da fábrica, depósito incompleto e reentrância, tudo sobre o clone |

**Como funciona o `fuzzS1.test.ts`:**

- **Gerador pseudoaleatório:** `mulberry32`, determinístico.
- **Parâmetros:** `FUZZ_SEED` (padrão 20261009), `FUZZ_RUNS` (300) e `FUZZ_STEPS` (20).
- **Passos:** cada passo sorteia um ator ({αc, αp, αa, αa2, terceiro}) e uma ação (σ1–σ8, ou uma transferência direta ao contrato, chamada D). Metade dos passos é guiada para eventos habilitados.
- **Relógio:** antes de cada passo, avança por um intervalo sorteado, com preferência pelas vizinhanças dos prazos (prazo − 1, prazo, prazo + 1).
- **Modelo de referência:** prevê aceitação ou reversão, o próximo estado e os efeitos de entrada e saída de valor.
- **Verificações após cada passo:**
- a aceitação ou reversão coincide com a prevista;
- o estado coincide com o do modelo;
- B(ρ) = 𝓕(s);
- saldo real = B(ρ) + D;
- árbitros e terceiro nunca recebem valor, e a soma de todos os saldos se conserva.

### 9.7 `scripts/`

| Arquivo | Função |
|---|---|
| `medirGasReal.ts` | Implanta acordos novos e mede o `gasUsed` de cada transação, nos ciclos nominal, com disputa (decisão integral, parcial, do substituto e divisão igual), de inexecução, via Δt4 e com evidências CIDv1, e sobre o clone. Cada medição usa um token novo, para que os destinatários partam de saldo zero. Com a variável `TOKEN` (`mock`, `usdc`, `brz`, `brl1`, um endereço ou `todos`), repete os ciclos com o token escolhido no fork da Polygon PoS, com carteiras novas por acordo, e grava `scripts/out/comparacaoTokens.json`. Com `REGRAS=chicago`, todas as medições saem com as regras de gás da Polygon (a comparação vai para `comparacaoTokens_chicago.json`) |
| `tracoDemonstracao.ts` | Executa seis ciclos de demonstração e registra, a cada passo, dia, ator, chamada, resultado ou erro, estado, saldos, eventos e gás. Grava `scripts/out/tracoDemonstracao.json`. Os ciclos: **A** disputa com decisão parcial; **B** liberação automática por Δt4; **C** inexecução, Δt3 e devolução; **D** cancelamento por Δt1; **E** cancelamento por Δt2; **F** disputa sem decisão, terminando em divisão igual |
| `cicloAmoy.ts` | Executa um ciclo nominal e um com disputa na rede de teste Polygon Amoy, três vezes cada, com o `MockERC20` ou com o USDC de teste da Circle (`AMOY_TOKEN`). Antes de cada ciclo, deixa o contratante com exatamente `v` e o prestador com zero. Grava hash, bloco, `gasUsed`, gás intrínseco, gás de execução e preço efetivo em `scripts/out/cicloAmoy_<token>.json`. Exige `AMOY_RPC_URL` e três chaves privadas por variável de ambiente. Na Amoy, usa taxas EIP-1559 explícitas (gorjeta de ao menos 25 Gwei) e cancela transações presas de execuções anteriores. Na rede local, roda o mesmo roteiro como referência (`cicloLocal_mock.json`), com o gás recalculado com as regras da Polygon ao lado |
| `inspecionarTokens.ts` | No fork, lê a implementação de cada proxy (USDC, BRZ e BRL1) e registra as funções de lista de bloqueio, pausa, registro de acesso e recuperação de saldo encontradas no bytecode |
| `testeH3Fork.ts` | No fork, personifica os endereços de bloqueio e de pausa do USDC e do BRZ e executa quatro cenários: prestador bloqueado em ENTREGUE, prestador bloqueado em EM_DISPUTA, contrato bloqueado e token pausado |
| `lib/chicago.ts` | Recalcula o gás de uma transação do Hardhat com as regras do hardfork Chicago da Polygon (PIP-88): percorre o traço opcode a opcode, confere que reproduz o `gasUsed` do Hardhat e reprecifica o primeiro acesso a cada posição de armazenamento e os reembolsos. Conferido contra as transações da Amoy com o `MockERC20` |
| `conferirRegrasGas.ts` | No fork de uma rede, obtém por busca binária com `eth_call` o menor limite de gás com que a implantação do `MellowProtocol` não reverte, no Hardhat e na própria rede, no bloco do fork, e grava a diferença em `scripts/out/conferenciaRegras_<rede>.json`. Na Arbitrum, registra também a decomposição do `NodeInterface` entre execução e parcela de L1 |
| `precoGasRedes.ts` | Para cada rede com URL definida e cada um dos 30 dias de 10/09 a 09/10/2026, acha o último bloco até 23:59:59 UTC e calcula a mediana do preço efetivo (taxa base + gorjeta no percentil 50) dos 20 blocos que terminam nele; na Arbitrum, só a taxa base, lida dos blocos. Grava a mediana dos 30 dias, os valores diários e o tempo médio de bloco da janela em `scripts/out/precoGasRedes.json` |
| `taxaL1.ts` | No fork da Arbitrum, da OP Mainnet ou da Base, executa o ciclo nominal e o caso conservador, serializa as transações com o `chainId` da rede principal e consulta, em cada bloco diário da janela, o `GasPriceOracle` (OP Stack) ou o `NodeInterface` (Arbitrum). Grava a mediana dos 30 dias em `scripts/out/taxaL1_<rede>.json` |
| `custoRedes.ts` | Junta o gás de cada rede, o preço do gás, a taxa de L1 e as cotações arquivadas e calcula o custo em reais do ciclo nominal e do caso conservador, comparado com o teto de R$ 3,00. Grava `scripts/out/custoRedes.json` |
| `compararKleros.ts` | No fork da Polygon, com o USDC, implanta a `MultipleArbitrableTokenTransaction` e o `CentralizedArbitrator` do Kleros e mede cinco cenários equivalentes aos do MellowProtocol (liberação normal, liberação por prazo, inexecução, disputa com decisão integral e com divisão). Registra os comportamentos sem equivalente e confere que a custódia não fica com saldo. Com `REGRAS=chicago`, grava `comparacaoKleros_chicago.json` |
| `lib/fork.ts` | Endereços dos tokens e do USDC de cada rede, escolha da rede (`REDE`), preparação do fork, carteiras determinísticas, gravação de saldo no armazenamento do token, implantação de um acordo com P padrão e decodificação do motivo de reversão |
| `out/owlracle_2026-10-10.json` | Resposta arquivada da API de histórico de preço do gás usada na conversão para reais |

### 9.8 `gas.py`

Consulta a API de histórico da Owlracle (30 fechamentos diários), calcula a mediana do preço do gás na Polygon e converte os valores de gás medidos para reais:

```
C_BRL = G × P_gas × 10⁻⁹ × P_POL × P_USD/BRL
```

Cada cenário é comparado com o teto de R$ 3,00. A chave da API vem de `OWLRACLE_API_KEY`, e `P_POL` e `P_USD_BRL` podem ser informados por variável de ambiente; os padrões são os valores adotados (US$ 0,1020 e R$ 4,9892). O dicionário `GAS` contém os valores medidos por `medirGasReal.ts` com as regras de gás da Polygon (`REGRAS=chicago`), inclusive o caso conservador com USDC, BRZ e BRL1.

### 9.9 `modelo/`

| Arquivo | Função |
|---|---|
| `mellow_uppaal.xml` | Autômato temporizado M_τ com relógios `x0`, `xent` e `xd`; variáveis de saldo, pagamentos, liquidações e desfecho; invariantes que representam H2; e 13 consultas de S1, S2, L1, horizonte T_max, ausência de bloqueio, alcançabilidade e valores da divisão igual |
| `explorar_discreto.py` | Reimplementação do mesmo autômato em Python, explorada exaustivamente em tempo discreto com passo de 1/2; aceita um ajuste de T_max (`-1`) para o teste de sensibilidade |
| `verifyta_saida.txt` | Saída completa do `verifyta` (UPPAAL 5.0.0), com a execução principal e a de sensibilidade |
| `README.md` | Como executar e resultados |

### 9.10 Arquivos de configuração e documentação

| Arquivo | Função |
|---|---|
| `hardhat.config.ts` | Solidity 0.8.20 com otimizador (200 *runs*) e `viaIR`, e 0.4.24 para os contratos de comparação do Kleros; rede local, que com `FORK=1` vira um fork da rede escolhida em `REDE` (Polygon PoS por padrão, no bloco 99 300 000; Ethereum, Arbitrum One, OP Mainnet ou Base no mesmo instante), com a URL em `<REDE>_RPC_URL` e o bloco em `FORK_BLOCK`; rede Amoy (lida de variáveis de ambiente); gas reporter; TypeChain para ethers v6 |
| `.solcover.js` | Exclui `contracts/comparadores` da cobertura |
| `tsconfig.json` | Compilação TypeScript de testes e scripts (modo estrito) |
| `package.json` | Dependências (Hardhat, OpenZeppelin 5, TypeScript e `openzeppelin-solidity` 1.12.0, importado pela custódia do Kleros) e atalhos `compile`, `test`, `coverage`, `gas` e `slither` (que filtra `contracts/comparadores`) |
| `.gitignore` | Exclui dependências, saídas geradas e arquivos de segredos |
| `MellowProtocol_Regras_e_Roteiro.md` | Especificação normativa e roteiro de testes, gás e auditoria |
| `RELATORIO_EXPERIMENTOS.md` | Resultados medidos, critérios de sucesso, histórico de revisões e limitações |
| `README.md` | Apresentação curta e comandos |
| `LICENSE` | Licença Apache 2.0 |

---

## 10. Como executar

**Pré-requisitos:** Node.js e npm. Python 3 para `gas.py` e para o explorador do modelo. Opcionalmente, UPPAAL 5.x e Slither.

```bash
npm install                                   # dependências
npm run compile                               # compila os contratos e gera os tipos
npm test                                      # suíte completa
npm run coverage                              # cobertura de código
FUZZ_SEED=20261012 npx hardhat test test/fuzzS1.test.ts   # fuzzing com outra semente
npx hardhat run scripts/medirGasReal.ts       # gás por recibo (regras do Hardhat)
REGRAS=chicago npx hardhat run scripts/medirGasReal.ts   # gás com as regras da Polygon
npx hardhat run scripts/tracoDemonstracao.ts  # traço de demonstração
python3 modelo/explorar_discreto.py           # exploração discreta do modelo
python3 modelo/explorar_discreto.py -1        # sensibilidade com T_max − 1
verifyta -u modelo/mellow_uppaal.xml          # verificação no UPPAAL
npm run slither                               # auditoria estática
OWLRACLE_API_KEY=... python3 gas.py           # preço do gás e conversão para BRL
set -a; source .env; set +a                   # POLYGON_RPC_URL, com estado histórico
FORK=1 TOKEN=todos REGRAS=chicago npx hardhat run scripts/medirGasReal.ts   # comparação de tokens no fork
FORK=1 npx hardhat run scripts/testeH3Fork.ts                # H3 com bloqueio e pausa reais
FORK=1 npx hardhat run scripts/inspecionarTokens.ts          # controles dos tokens
npx hardhat run scripts/cicloAmoy.ts          # referência local do roteiro da Amoy
set -a; source .env.amoy; set +a; npx hardhat run scripts/cicloAmoy.ts --network amoy
set -a; source .env.amoy; set +a; AMOY_TOKEN=usdc npx hardhat run scripts/cicloAmoy.ts --network amoy
FORK=1 REDE=base TOKEN=todos npx hardhat run scripts/medirGasReal.ts   # gás em outra rede (BASE_RPC_URL)
FORK=1 REDE=base npx hardhat run scripts/conferirRegrasGas.ts          # regras de gás da rede
npx hardhat run scripts/precoGasRedes.ts                               # preço do gás das cinco redes
FORK=1 REDE=base npx hardhat run scripts/taxaL1.ts                     # taxa de L1 (arbitrum, optimism, base)
npx hardhat run scripts/custoRedes.ts                                  # custo em reais por rede
FORK=1 REGRAS=chicago npx hardhat run scripts/compararKleros.ts        # comparação com o Kleros
```

---

## 11. Resultados da revisão 7

Resumo; os valores completos e as fontes estão no relatório de experimentos.

| Verificação | Resultado |
|---|---|
| Testes | 210 passando |
| Matriz δ | 64/64 células (13 definidas e 51 ∅), no contrato principal e no clone |
| Cobertura de código | 100% de instruções, ramos, funções e linhas nos três contratos |
| *Fuzzing* de S1 | 10 sementes × 6 000 passos, sem divergência; as 13 transições exercitadas em todas |
| Mutação | 9 mutações deliberadas, todas detectadas |
| UPPAAL | 13 consultas satisfeitas (33 estados simbólicos); com T_max − 1, só L1 com horizonte falha |
| Exploração discreta | 171 215 estados, sem violações; os três desfechos de EM_DISPUTA alcançados |
| Slither | 12 achados, nenhum Alto ou Médio |
| Regras de gás | Valores com as regras da Polygon (hardfork Chicago), conferidas contra a Amoy; o Hardhat cobra de 13% a 18% menos nos ciclos |
| Gás, ciclo nominal | 334 275 (R$ 0,0559) |
| Gás, pior ciclo medido | 571 868, disputa com divisão igual e evidências CIDv1 (R$ 0,0957; 3,19% do teto) |
| Com implantação e `approve` | 2 412 504 (R$ 0,4037; 13,46% do teto) |
| Tokens reais (fork da Polygon PoS) | Por acordo, no caso conservador: USDC R$ 0,4147, BRZ R$ 0,4210 e BRL1 R$ 0,4237 (até 14,12% do teto) |
| Amoy | 45 transações com o `MockERC20` (três repetições), iguais ao gás recalculado com as regras da Polygon; 45 com o USDC de teste (três repetições), iguais ao USDC da rede principal no fork com as mesmas regras |
| Premissa H3 (fork) | Bloqueio de parte ou do contrato e pausa do USDC e do BRZ retêm o valor até a ação do emissor |
| Outras redes (USDC, caso conservador) | Ethereum R$ 2,5152 (83,84% do teto, acima dele em 14 dos 30 dias); Arbitrum One R$ 0,5960; Base R$ 0,1785; OP Mainnet R$ 0,0008; Polygon PoS R$ 0,4133 com o preço calculado da cadeia |
| Kleros (mesmo fork, USDC) | Sem disputa, gás equivalente (433 740 contra 444 458); com disputa, de 58% a 61% mais gás; custódia implantada uma vez (2 246 295); taxa de arbitragem de 36 xDAI por rodada; sem prazo para o árbitro decidir |

---

## 12. Limitações conhecidas

- **Independência dos árbitros.** O contrato garante que os árbitros são distintos das partes e entre si, mas não que sejam independentes: uma parte pode indicar um endereço que controla. Cabe às partes conferir os árbitros antes de σ1 e σ2, o que pressupõe que o endereço possa ser associado a uma pessoa ou instituição fora da cadeia.
- **Incentivo criado pela divisão igual.** Quem espera uma decisão desfavorável pode preferir o desfecho padrão e tentar convencer os dois árbitros a não decidir. A divisão igual garante a saída de EM_DISPUTA, não a justiça do desfecho.
- **Disputa de ordem após os prazos.** Depois do vencimento de um prazo, a operação da parte e σ7 ficam habilitadas ao mesmo tempo, e prevalece a primeira incluída em bloco.
- **Premissas de vivacidade.** L1 depende de H2 (alguém aciona σ7 a tempo) e de H3 (o *token* não reverte transferências às partes). O teste no fork mostra que o bloqueio de uma parte ou do contrato e a pausa do USDC e do BRZ retêm o valor no contrato até a ação do emissor; o BRL1 tem pausa e registro de acesso com o mesmo efeito.
- **Ambiente de medição.** O gás é medido no Hardhat e recalculado com as regras da Polygon. O recálculo foi conferido contra a Amoy no `MockERC20` e no USDC de teste e contra a rede principal na implantação; no BRZ e no BRL1, que não têm versão na Amoy, não há conferência direta transação a transação.
- **Variante clonável.** É experimental: reduz o custo de criação, mas encarece cada chamada e muda o mapeamento de P estabelecido na rastreabilidade.

---

## 13. Glossário

| Termo | Significado |
|---|---|
| MEFD | Máquina de Estados Finita Determinística |
| *Escrow* | Custódia de valor por terceiro até o cumprimento de condições |
| ERC-20 | Padrão de *token* fungível na EVM |
| EVM | Máquina virtual do Ethereum, usada também pela Polygon PoS |
| CID | *Content Identifier* do IPFS, endereço derivado do conteúdo |
| *Watchdog* | Relógio que habilita σ7 quando um prazo vence |
| Checks-effects-interactions | Ordem de execução: verificar, alterar o estado e só então chamar contratos externos |
| `nonReentrant` | Modificador que impede que uma função seja reentrada durante a própria execução |
| EIP-1167 | Padrão de proxy mínimo (clone) que delega a execução a uma implementação única |
| UPPAAL | Ferramenta de verificação de modelos para autômatos temporizados |
| Slither | Analisador estático de contratos Solidity |
| Gás | Unidade de custo computacional de uma transação na EVM |
| T_max | Horizonte máximo até um estado absorvente, sob as premissas H2 e H3 |

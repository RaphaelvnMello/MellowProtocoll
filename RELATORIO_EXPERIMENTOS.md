# MellowProtocol — Relatório de Experimentos

> Consolidação dos 4 critérios de sucesso (Seção "Fase D" do roteiro). Este relatório acompanha o Capítulo 4 da dissertação; quando houver divergência, o capítulo e o código desta revisão prevalecem sobre versões anteriores deste arquivo.

Execução original: 2026-08-23 (coleta de `P_gas`). Revisões 1 a 3: 2026-10-09. Revisão 4: 2026-10-20 (cotações de 10/10/2026, as da dissertação). Revisão 5: 2026-12-19 (árbitro substituto e divisão igual em EM_DISPUTA). Revisões 6 e 7: 2026-12-27 (fork, regras de gás da Polygon, Amoy, comparação entre redes e com a custódia do Kleros). Stack: Solidity 0.8.20 (`viaIR: true`, `optimizer runs: 200`), Hardhat 2.29.1, OpenZeppelin Contracts 5.6.1, Slither 0.11.6.

---

## 0. Histórico de correções

### Revisão 1

1. **Cobertura da matriz δ confundida com cobertura de código.** A versão original declarava o critério 2 satisfeito com 100% de `solidity-coverage`. Essa métrica mede linhas e ramos, não as 64 células da matriz δ (8 estados × 8 σ). A suíte original exercitava as 12 transições definidas, mas apenas 23 das 52 células ∅ (35/64). Corrigido com [test/matrizEstados.test.ts](test/matrizEstados.test.ts), que gera as 52 verificações a partir da declaração da matriz. `accessControl.test.ts` passou a cobrir apenas o controle de acesso por ator.
2. **Ordenação dos prazos não verificada.** O construtor passou a exigir `τ_aceite < τ_financ < τ_exec` (erro `PrazosInvalidos`), com testes em [dispute.test.ts](test/dispute.test.ts).

### Revisão 2

3. **Gás de σ8 e do ciclo com disputa calculados por média.** O `hardhat-gas-reporter` relatava 75 361 para `executarDecisao`, média de decisões integrais (1 transferência) e parciais (2 transferências), e o ciclo de 380 069 era uma soma de médias. A medição passou a ser por recibo ([scripts/medirGasReal.ts](scripts/medirGasReal.ts)).
4. **Implantação fora do custo.** Cada acordo exige uma implantação própria; a leitura conservadora do critério 3 soma implantação e ciclo.
5. **Faixa de implantação e custo de clone estimados.** Substituídos por medições, com a variante experimental [MellowProtocolClonable.sol](contracts/experimental/MellowProtocolClonable.sol) e a fábrica [MellowProtocolCloneFactory.sol](contracts/experimental/MellowProtocolCloneFactory.sol).

### Revisão 3

6. **Chave da API exposta.** A chave da Owlracle estava gravada em `gas.py`. O script passou a lê-la de `OWLRACLE_API_KEY`. O histórico do repositório foi reescrito e a chave antiga não consta de nenhum commit publicado; ainda assim, deve ser revogada no painel da Owlracle.
7. **`P_gas` com duas metodologias.** A versão anterior deste relatório afirmava não haver acesso a dados históricos e tratava 376 Gwei como pico pontual, enquanto `gas.py` calcula a mediana real de 30 dias (374,86 Gwei em 23/08/2026, valor adotado à época). A Seção 3.2 passa a usar apenas a mediana; a revisão 4 a substitui pela janela de 10/10/2026.
8. **Câmbio sem fonte e em data sem cotação oficial.** A coleta de 23/08/2026 caiu em um domingo, sem PTAX. Adotou-se a PTAX de venda de 21/08/2026 (último dia útil anterior), R$ 5,1625 (R$ 5,1619 é a taxa de compra do mesmo dia), substituída na revisão 4.
9. **Variante clonável validada apenas parcialmente.** Acrescentado [test/experimental/clonableConformidade.test.ts](test/experimental/clonableConformidade.test.ts), que aplica ao clone a mesma verificação do contrato principal (70 testes). Cobertura de código de 100% também em `MellowProtocolClonable.sol` e `MellowProtocolCloneFactory.sol`.
10. **Inconsistências internas deste relatório.** Contagem do Slither (12 → 7 → 8), gás de σ6 (75 637, e não a média 75 647), referências a números de linha (substituídas por nomes de função) e menção a "~91% citados na dissertação" (valor que não consta dos capítulos) corrigidas.

11. **Custo incompleto e evidências curtas.** O `approve` obrigatório antes de σ2 (45 945) não era medido, e as evidências de σ4 e σ6 eram identificadores curtos. Com CIDv1 de 59 caracteres, o ciclo com disputa sobe para 481 728. Ambos passaram a constar de `scripts/medirGasReal.ts`.

### Revisão 4

12. **Cotações desatualizadas em relação à dissertação.** A Seção 3.2 ainda convertia o gás com as cotações de agosto (374,86 Gwei, US$ 0,1091 e R$ 5,1625). Passa a usar as do Capítulo 4 da dissertação: mediana de 328,79 Gwei na janela encerrada em 09/10/2026 (resposta arquivada em [scripts/out/owlracle_2026-10-10.json](scripts/out/owlracle_2026-10-10.json)), POL a US$ 0,1020 (CoinGecko, 10/10/2026) e PTAX de venda de R$ 4,9892 (09/10/2026). Os valores de gás não mudaram e foram confirmados pela reexecução de `scripts/medirGasReal.ts` em 20/10/2026.
13. **Contagem de testes da variante clonável.** O arquivo `clonableConformidade.test.ts` tem 70 testes, e não 68.
14. **Premissas de vivacidade.** L1 depende de três premissas (H1 a H3), e não de duas: a resposta do árbitro, o acionamento de σ7 e a não reversão das transferências do *token*. Superado na revisão 5 (item 15): com o árbitro substituto e a divisão igual, L1 passa a depender só de H2 e H3.

**Correção de σ2 (out. 2026).** `financiar` passou a gravar o estado antes da transferência e a usar `nonReentrant`, no contrato principal e no clone. Um teste com token que aciona o remetente durante `transferFrom` (`MaliciousERC20`, gatilho no remetente) mostrava que, na versão anterior, uma chamada de σ7 após τ_financ levava o contrato a CANCELADO no meio do depósito, estado sobrescrito por FINANCIADO, com emissão de `ContratoCancelado`. Com a correção, a reentrada é bloqueada. Todas as medições abaixo referem-se à versão corrigida (σ2 passou de 58 265 para 60 575 de gás; as funções com `nonReentrant` subiram 66 de gás cada; a implantação caiu para 1 606 196).

**Teste de propriedade de S1 (out. 2026).** Acrescentado [test/fuzzS1.test.ts](test/fuzzS1.test.ts), descrito na Seção 1.1.

### Revisão 5

15. **EM_DISPUTA sem saída garantida.** A única saída de EM_DISPUTA era σ8, executada pelo árbitro. Sem resposta dele, os fundos ficavam retidos indefinidamente, e L1 dependia da premissa H1. O vetor P ganhou o árbitro substituto αa2 e os intervalos Δt5 e Δt6, com janelas exclusivas contadas a partir de τ_disp, gravado por σ6 e por σ7 em Δt3: αa decide até τ_disp + Δt5; αa2 decide em (τ_disp + Δt5, τ_disp + Δt5 + Δt6]; depois disso, σ7 liquida por divisão igual (⌊v/2⌋ a αp e v − ⌊v/2⌋ a αc). A matriz δ passa a ter 13 células definidas e 51 ∅, e L1 deixa de depender de H1.
16. **Árbitro sem verificação em relação às partes.** O construtor e a fábrica passam a rejeitar αa ∈ {αc, αp} e αa2 ∈ {αc, αp, αa}, com o erro novo `ArbitroInvalido`.
17. **Premissas de instanciação apenas declaradas.** `t0 < τ_aceite`, `Δt_insp > 0` e `αc ≠ αp` passam a ser verificadas no construtor e na fábrica, junto com `Δt5 > 0` e `Δt6 > 0`.
18. **Gás do clone medido com saldos prévios.** Na seção do clone de `scripts/medirGasReal.ts`, todos os clones compartilhavam o mesmo token. A partir da segunda medição, os destinatários já tinham saldo, o que barateava cada transferência em cerca de 17 000 de gás. Cada clone passa a usar um token novo, como no contrato principal. Com isso, o σ8 parcial do clone passa de 71 699 para 91 382 de gás: a maior parte da diferença vem da correção da medição, e o restante, da leitura das janelas.
19. **Ciclo de inexecução somado, e não medido.** O custo de 222 459 era a soma de medições de ciclos diferentes. O ciclo passa a ser medido diretamente (σ1 a σ3, σ7 em Δt3 e σ8), com e sem decisão de árbitro.

20. **Soma de prazos sujeita a estouro.** As guardas de EM_DISPUTA calculavam `τ_disp + Δt5 + Δt6`. Com Δt5 ou Δt6 próximos do máximo de `uint256`, a soma estourava, e σ8 (dos dois árbitros) e σ7 reverteriam sempre por *panic*, retendo os fundos em EM_DISPUTA. O construtor aceitava esses valores, pois só exige Δ > 0. As guardas passam a comparar o tempo decorrido (`block.timestamp − τ_disp`, que não estoura porque τ_disp ≤ t) com Δt5 e Δt6, sem somar prazos; a guarda de Δt4 foi reescrita da mesma forma (`block.timestamp − τ_ent`). A semântica não muda para valores representáveis: as fronteiras são as mesmas, e o *fuzzing* produz estatísticas idênticas nas dez sementes. Com Δ enormes, as janelas apenas se alongam, e há testes para esse caso no contrato principal e no clone.

Efeitos da revisão 5 no gás: σ6 e σ7 em Δt3 passam a gravar τ_disp (cerca de +22 000 cada), σ8 lê as janelas (cerca de +2 300), e a implantação sobe para 1 784 611. As demais funções variam em menos de 100 de gás.

### Revisão 6

Os contratos do protocolo não mudam nesta revisão; mudam os scripts de medição.

21. **Gás medido só com um token mínimo.** O `MockERC20` não tem proxy, lista de bloqueio nem pausa, e subestima o custo das chamadas ao token. A rede local passa a poder rodar como bifurcação da Polygon PoS num bloco fixo (`FORK=1` no `hardhat.config.ts`), e `scripts/medirGasReal.ts` ganha o parâmetro `TOKEN`, que repete os ciclos com o USDC, o BRZ e o BRL1 reais (Seção 3.4).
22. **H3 apenas declarada.** `scripts/testeH3Fork.ts` mostra, com o código real do USDC e do BRZ, que o bloqueio de uma parte ou do contrato e a pausa do token fazem as saídas reverterem, e `scripts/inspecionarTokens.ts` registra os controles administrativos dos três tokens (Seção 1.4).
23. **Repetições da Amoy não comparáveis.** `scripts/cicloAmoy.ts` reutilizava o mesmo token nos dois ciclos, e no segundo o prestador já tinha saldo. O script passa a normalizar os saldos antes de cada ciclo, a repetir cada ciclo (três vezes por padrão), a aceitar o USDC de teste da Circle e a registrar a parcela de execução do gás, que não depende dos endereços (Seção 1.3).
24. **Gás medido com a tabela do Ethereum.** A execução na Amoy mostrou que a Polygon PoS cobra mais que o Hardhat por toda transação que acessa armazenamento: desde o hardfork Chicago (PIP-88), a primeira leitura de uma posição custa 5 460 em vez de 2 100, e a primeira escrita 2 940 em vez de 2 100. O gás da implantação na rede principal, obtido por `eth_call`, é igual ao da Amoy. `scripts/lib/chicago.ts` recalcula o gás de cada transação do Hardhat com essas regras e reproduz exatamente as transações da Amoy com o `MockERC20`. `medirGasReal.ts` passa a aceitar `REGRAS=chicago`, e as Seções 3.1 a 3.4 passam a trazer o gás da Polygon, de 13% a 18% maior nos ciclos (Seção 3.0).
25. **Documentação.** A docstring de `gas.py` citava 374,86 Gwei como valor da dissertação; o valor adotado é 328,79 Gwei. A licença do `package.json` passa de ISC para Apache-2.0, a mesma do arquivo `LICENSE`. Os valores padrão de `P_POL` e `P_USD_BRL` em `gas.py` ainda eram os de agosto (US$ 0,1091 e R$ 5,1625) e passam a ser os adotados (US$ 0,1020 e R$ 4,9892), e o dicionário `GAS` passa aos valores com as regras da Polygon.

A rodada da Amoy com o USDC de teste (três repetições) foi feita em 27/12/2026 e coincide com o fork da rede principal (Seção 1.3).

### Revisão 7

Os contratos do protocolo não mudam nesta revisão. Entram duas comparações e os scripts que as reproduzem.

26. **Custo medido só na Polygon PoS.** O critério de R$ 3,00 dependia de uma única rede. O fork passa a aceitar a Ethereum, a Arbitrum One, a OP Mainnet e a Base (`REDE` no `hardhat.config.ts`), com o USDC nativo de cada uma. `scripts/conferirRegrasGas.ts` confirma que o Hardhat cobra a execução com as mesmas regras dessas redes. `scripts/precoGasRedes.ts` calcula o preço do gás de cada rede com o mesmo método e a mesma janela. `scripts/taxaL1.ts` consulta os oráculos dos rollups para a taxa de dados na Ethereum, e `scripts/custoRedes.ts` junta tudo em reais (Seção 3.5).
27. **Comparação com escrows existentes fora do repositório.** A custódia arbitrável do Kleros (`MultipleArbitrableTokenTransaction`) passa a ser medida no mesmo fork, com o mesmo token e as mesmas regras de gás, por `scripts/compararKleros.ts`. Os contratos copiados ficam em `contracts/comparadores/kleros`, fora da cobertura e do Slither do protocolo (Seção 3.6).
28. **Configuração.** A opção `L1` do `gasReporter` não existe na versão instalada do `hardhat-gas-reporter` (1.0.10), que a ignorava; foi retirada, e o `tsc` passa sem erros.

Estado atual: **210 testes passando**, cobertura de 100% em todos os eixos nos três contratos do protocolo, Slither sem alertas Alta/Média (12 achados Baixa/Informacional no protocolo, mais 1 informacional sobre a versão do compilador dos contratos de comparação).

---

## 1. Propriedades formais (S1, S2, L1) — verificação por inspeção

### S1 — Integridade do saldo

O único caminho que credita o contrato, `financiar`, verifica o diferencial de saldo (`saldoDepois - saldoAntes == v`) e reverte com `DepositoInvalido` se o crédito for menor que `v`. Exercitado com `FeeOnTransferERC20` (taxa de 1%) no contrato principal e no clone.

Os caminhos que debitam o contrato transferem exatamente o saldo custodiado: `aprovarPagamento` e `acionarWatchdog` em ENTREGUE liberam `v` a αp; `executarDecisao(valor)` libera `valor` a αp e `v - valor` a αc; `acionarWatchdog` em EM_DISPUTA libera `⌊v/2⌋` a αp e `v − ⌊v/2⌋` a αc. As duas saídas de EM_DISPUTA usam a mesma função interna, `_liquidarDisputa`, e em todas o saldo final é 0. O estado é atualizado e o evento emitido antes de `safeTransfer`.

Premissas de instanciação: o construtor (e a fábrica, no clone) impõe `t0 < τ_aceite < τ_financ < τ_exec`, `Δt_insp`, `Δt5` e `Δt6` positivos, `αc ≠ αp`, endereços não nulos e árbitros distintos das partes e entre si.

### 1.1 S1 por teste de propriedade (*fuzzing* com semente fixa)

`test/fuzzS1.test.ts` executa sequências aleatórias de chamadas sobre implantações novas, sem ferramentas além do Hardhat. Configuração padrão: semente 20261009, 300 campanhas de 20 passos (6 000 passos).

**Como os passos são sorteados:**
- Cada passo é uma das oito funções de Σ, chamada por αc, αp, αa, αa2 ou um terceiro, ou então uma transferência direta do terceiro ao contrato (componente D).
- Metade dos passos é guiada para eventos habilitados, para alcançar os estados profundos. Em EM_DISPUTA, os passos guiados alternam σ8 pelo principal, σ8 pelo substituto e σ7 por um terceiro.
- O relógio é posicionado com `setNextBlockTimestamp`, com preferência por τ − 1, τ e τ + 1 do prazo do estado corrente. Em EM_DISPUTA, os prazos são τ_disp + Δt5 e τ_disp + Δt5 + Δt6.

**Modelo de referência.** É escrito a partir da tabela de transição e do quadro de *watchdogs* do Capítulo 3, e não a partir do código. Ele prevê, a cada passo, a aceitação ou a reversão, o estado seguinte e os efeitos e_in e e_out.

**O que se verifica após cada passo:**
1. A aceitação ou reversão observada é igual à prevista (δ e guardas).
2. O estado no contrato é igual ao estado do modelo.
3. B(ρ) = 𝓕(s) (S1).
4. Saldo real = B(ρ) + D.
5. Árbitros e terceiro não recebem valor; a soma dos saldos se conserva; σ5, σ7 (Δt4), σ8 e σ7 em EM_DISPUTA creditam exatamente v, `valor` e v − `valor`, e ⌊v/2⌋ e v − ⌊v/2⌋ aos destinatários.

**Resultado com a semente padrão:**
- 6 000 passos: 909 transições aceitas, 4 623 chamadas revertidas e 468 transferências diretas.
- As 13 transições definidas foram exercitadas, de 8 (ENTREGUE, σ7) a 199 (CRIADO, σ1) vezes; em EM_DISPUTA, 32 decisões por σ8 (22 do substituto) e 67 divisões iguais.
- Nenhuma divergência.

**Dez sementes (20261009 a 20261018).** Nenhuma divergência; as 13 transições exercitadas em todas.

| Semente | Aceitas | Revertidas | Transferências diretas | Decisões do substituto | Divisões iguais |
|---|---:|---:|---:|---:|---:|
| 20261009 | 909 | 4 623 | 468 | 22 | 67 |
| 20261010 | 958 | 4 605 | 437 | 18 | 59 |
| 20261011 | 997 | 4 530 | 473 | 20 | 67 |
| 20261012 | 976 | 4 583 | 441 | 18 | 62 |
| 20261013 | 980 | 4 554 | 466 | 18 | 71 |
| 20261014 | 960 | 4 566 | 474 | 23 | 60 |
| 20261015 | 997 | 4 533 | 470 | 21 | 71 |
| 20261016 | 965 | 4 528 | 507 | 25 | 52 |
| 20261017 | 922 | 4 600 | 478 | 19 | 55 |
| 20261018 | 984 | 4 559 | 457 | 21 | 66 |

Reproduzir: `FUZZ_SEED=<semente> npx hardhat test test/fuzzS1.test.ts`.

**Sensibilidade (mutação manual, sem patches versionados).** Quatro alterações deliberadas no contrato foram todas detectadas:
- guarda de Δt4 com `<` em vez de `<=`;
- repartição de σ8 com perda de uma unidade;
- σ6 aceita em EM_EXECUCAO;
- guarda de Δt3 antecipada em 1 s.

Na revisão 5, cinco alterações na lógica nova:
- janela do principal fechada 1 s antes (`>=` em vez de `>`): detectada pelo *fuzzing* em 7 das 10 sementes e, sempre, pelo teste de fronteira de `dispute.test.ts`;
- divisão igual liberada em τ_disp + Δt5 + Δt6 exato (`<` em vez de `<=`): detectada;
- σ7 em Δt3 sem gravar τ_disp: detectada;
- substituto aceito na janela do principal: detectada;
- divisão igual com ⌊v/2⌋ + 1 ao prestador: detectada.

As cinco foram refeitas sobre a forma final das guardas (tempo decorrido desde τ_disp), com o mesmo resultado; cada uma também faz falhar ao menos um teste unitário. O contrato foi restaurado após cada mutação.

**Alcance.** É verificação por amostragem, não prova. A garantia de S1 continua sendo a demonstração por indução do Capítulo 3. O teste mostra que a implementação concorda com o modelo nas trajetórias sorteadas, inclusive com transferências diretas e nas fronteiras dos prazos.

### 1.2 Modelo temporizado para o UPPAAL e exploração discreta

`modelo/mellow_uppaal.xml` transcreve M_τ para o UPPAAL, com as consultas de S1, S2 e L1. A premissa H2 entra como invariante de localização; nenhuma premissa sobre os árbitros é necessária. Em EM_DISPUTA, o invariante passa a ser `xd <= DA + DS + EPS`, e três arestas saem do estado: σ8 do principal (`xd <= DA`), σ8 do substituto (`DA < xd <= DA + DS`) e σ7 com divisão igual (`xd > DA + DS`). Constantes: Δt5 = DA = 7, Δt6 = DS = 4 e V = 11, ímpar para exercitar o resto da divisão. O horizonte passa a ser T_max = TE + DI + DA + DS + 3·EPS = 39.

As consultas são as 10 da revisão 4, adaptadas, mais três: a decisão do substituto é alcançável, a divisão igual é alcançável, e a divisão igual sempre paga ⌊V/2⌋ a αp e V − ⌊V/2⌋ a αc.

**Execução no UPPAAL: verificado.** `verifyta -u modelo/mellow_uppaal.xml` (UPPAAL 5.0.0, licença acadêmica, 19/12/2026) declara satisfeitas as 13 consultas: S1 (duas), S2, cancelamento sem movimentação de valor, L1, L1 com horizonte T_max = 39, ausência de bloqueio, três de alcançabilidade da revisão 4, alcançabilidade da decisão do substituto e da divisão igual, e os valores da divisão igual. O espaço simbólico tem 33 estados (zonas), e cada consulta leva no máximo 1 ms de CPU. Saída completa em `modelo/verifyta_saida.txt`.

**Sensibilidade no UPPAAL.** Com T_max reduzido em uma unidade, apenas a consulta de L1 com horizonte deixa de ser satisfeita, e as outras doze continuam satisfeitas. Isso confirma no verificador que o horizonte é justo, como na exploração discreta abaixo. A saída está no mesmo arquivo, depois da execução principal.

**Exploração discreta.** `modelo/explorar_discreto.py` explora o mesmo modelo em tempo discreto, com passo de 1/2:
- 171 215 estados, sem violação de S1, S2, do horizonte T_max = 39, de ausência de bloqueio ou da divisão igual;
- os três desfechos de EM_DISPUTA (principal, substituto e divisão igual) são alcançados;
- o horizonte é justo: EM_DISPUTA é alcançável com x0 = T_max;
- com T_max − 1 (`python3 modelo/explorar_discreto.py -1`), o script acusa 4 violações de horizonte;
- sem a aresta de σ7 em EM_DISPUTA, o script acusa 561 estados de bloqueio, que é a situação da revisão 4 sem a premissa H1.

O script reimplementa em Python o autômato do XML; não lê o arquivo.

### 1.3 Rede de teste Amoy

`scripts/cicloAmoy.ts` executa um ciclo nominal e um ciclo com disputa na Polygon Amoy, repetidos, com o `MockERC20` (`AMOY_TOKEN=mock`) ou com o USDC de teste da Circle (`AMOY_TOKEN=usdc`, `0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582`). As evidências de σ4 e σ6 são CIDv1 de 59 caracteres, e σ8 libera 30% de `v` ao prestador. O árbitro substituto é um endereço gerado pelo script e registrado no JSON de saída; ele não assina transações nesses ciclos.

Antes de cada ciclo, o script deixa o contratante com exatamente `v` e o prestador com zero, e implanta um contrato novo. Sem isso, a partir da segunda repetição o prestador já teria saldo, e cada transferência a ele custaria cerca de 17 000 de gás a menos. Para cada transação, o script registra `gasUsed`, o gás intrínseco (21 000 mais o custo do calldata, e na criação o adicional de contrato) e a diferença entre os dois, que é a execução. O calldata muda com os bytes dos endereços das carteiras; a execução não muda, e é ela que se compara entre a Amoy e a rede local. Na Amoy, cada transação leva taxas EIP-1559 explícitas, com gorjeta de ao menos 25 Gwei, o mínimo aceito pela rede.

O mesmo script roda na rede local como referência (`npx hardhat run scripts/cicloAmoy.ts`, saída em [scripts/out/cicloLocal_mock.json](scripts/out/cicloLocal_mock.json)), e ali registra também o gás recalculado com as regras da Polygon (Seção 3.0).

**Execução na Amoy (27/12/2026), `MockERC20`, três repetições** ([scripts/out/cicloAmoy_mock.json](scripts/out/cicloAmoy_mock.json), com os 45 hashes):

| Transação | Execução na Amoy | Execução local, regras da Polygon | Execução local, Hardhat |
|---|---:|---:|---:|
| Implantação | 1 608 347 | 1 608 347 | 1 599 107 |
| `approve` | 25 189 | 25 189 | 24 349 |
| σ1 `aceitar` | 27 108 | 27 108 | 23 748 |
| σ2 `financiar` | 55 405 | 55 405 | 39 445 |
| σ3 `iniciarExecucao` | 9 284 | 9 284 | 6 764 |
| σ4 `confirmarEntrega` (CIDv1) | 132 630 | 132 630 | 120 870 |
| σ5 `aprovarPagamento` | 49 986 | 49 986 | 37 386 |
| σ6 `abrirDisputa` (CIDv1) | 132 301 | 132 301 | 120 541 |
| σ8 `executarDecisao` (30% de `v`) | 84 395 | 84 395 | 65 075 |

As três repetições deram valores idênticos entre si, nos dois ciclos. A execução na Amoy é igual à recalculada com as regras da Polygon em todas as transações, e maior que a do Hardhat em todas elas; foi essa diferença que levou à Seção 3.0. O preço efetivo foi de 63,8 Gwei, mas o preço do gás na Amoy não entra na conversão para reais.

Uma primeira rodada, em 19/12/2026, teve duas repetições, por falta de POL de teste, e deu os mesmos valores de execução da tabela; a rodada de 27/12/2026 a substitui no arquivo de saída.

**Execução na Amoy (27/12/2026), USDC de teste da Circle, três repetições** ([scripts/out/cicloAmoy_usdc.json](scripts/out/cicloAmoy_usdc.json), com os 45 hashes; `v` = 1 USDC):

| Transação | Execução, USDC | Execução, `MockERC20` | Diferença | `gasUsed` na Amoy | USDC no fork da rede principal, regras da Polygon (Seção 3.4) |
|---|---:|---:|---:|---:|---:|
| Implantação | 1 608 347 | 1 608 347 | 0 | 1 793 839 | — |
| `approve` | 44 761 | 25 189 | +19 572 | 66 357 | 66 357 |
| σ1 `aceitar` | 27 108 | 27 108 | 0 | 48 172 | 48 172 |
| σ2 `financiar` | 78 243 | 55 405 | +22 838 | 99 307 | 99 307 |
| σ3 `iniciarExecucao` | 9 284 | 9 284 | 0 | 30 348 | 30 348 |
| σ4 `confirmarEntrega` (CIDv1) | 132 630 | 132 630 | 0 | 155 218 | — |
| σ5 `aprovarPagamento` | 70 974 | 49 986 | +20 988 | 92 038 | 92 038 |
| σ6 `abrirDisputa` (CIDv1) | 132 301 | 132 301 | 0 | 154 889 | — |
| σ8 `executarDecisao` (30% de `v`) | 107 791 | 84 395 | +23 396 | 129 019 | 129 031 (25% de `v`) |

As três repetições deram valores idênticos entre si, nos dois ciclos. As transações que não movem o token custam o mesmo que com o `MockERC20`; as que movem (`approve`, σ2, σ5 e σ8) custam de 19 572 a 23 396 a mais, pelas verificações de lista de bloqueio e de pausa do USDC. O `gasUsed` na Amoy coincide com o do USDC da rede principal medido no fork com as regras da Polygon em todas as transações comparáveis. No σ8, a diferença de 12 vem só do calldata, porque os valores decididos são outros (30% contra 25% de `v`); o mesmo desvio de 12 aparece entre o `MockERC20` na Amoy (105 623) e no fork (105 635). Com isso, os acréscimos do USDC da Seção 3.4 ficam confirmados numa rede pública, embora o contrato de teste da Circle seja uma implantação diferente da usada na rede principal. O preço efetivo foi de 63,8 Gwei.

### 1.4 Premissa H3 com o código real dos tokens

L1 supõe que as transferências do token às partes não revertem (H3). Os três tokens reais da Seção 3.4 têm controles administrativos que podem violar essa premissa. [scripts/inspecionarTokens.ts](scripts/inspecionarTokens.ts) lê, no fork, a implementação de cada proxy e procura no bytecode os seletores dessas funções (saída em [scripts/out/inspecaoTokens.json](scripts/out/inspecaoTokens.json)):

| Token | Lista de bloqueio | Pausa | Outros controles |
|---|---|---|---|
| USDC | `blacklist`/`unBlacklist`, operadas por `blacklister()` | `pause`/`unpause`, por `pauser()` | — |
| BRZ | `blacklist`/`unBlacklist`, operadas por `blacklister()` | `pause`/`unpause`, por `pauser()` | — |
| BRL1 | registro externo de acesso (`accessRegistry()`, trocável por `accessRegistryUpdate`); endereços novos têm acesso, e a lista tem 14 entradas, logo funciona como lista de bloqueio | `pause`/`unpause`, por `PAUSER_ROLE` | `recoverTokens(address,uint256)`, por `RECOVERY_ROLE` |

[scripts/testeH3Fork.ts](scripts/testeH3Fork.ts) personifica no fork os endereços `blacklister()` e `pauser()` do USDC e do BRZ e executa quatro cenários com cada token (saída em [scripts/out/testeH3Fork.json](scripts/out/testeH3Fork.json)). O resultado é o mesmo nos dois tokens:

| Cenário | O que acontece |
|---|---|
| Prestador bloqueado em ENTREGUE | σ5 e σ7 em Δt4 revertem, e σ8 com valor positivo ao prestador também (testado com v/2). A única saída é σ6 seguida de σ8(0), que devolve `v` inteiro ao contratante |
| Prestador bloqueado em EM_DISPUTA, sem decisão | A divisão igual reverte, inclusive um ano depois. O acordo só termina depois que o emissor desbloqueia o prestador |
| O próprio contrato bloqueado | σ5, σ8 com qualquer valor e a divisão igual revertem. `v` fica retido até o desbloqueio |
| Token pausado | σ5 reverte durante a pausa e é aceito depois dela |

As reversões vêm do token, com as mensagens "Blacklistable: account is blacklisted" e "Pausable: paused" (USDC) e "blacklisted" e "ERC20Pausable: token transfer while paused" (BRZ). Em todos os casos o contrato permanece no estado anterior com `v` em custódia, e S1 continua valendo; o que falha é L1. Isso confirma por execução que H3 é necessária: o desfecho padrão da divisão igual não protege contra o emissor do token, e a vivacidade do acordo passa a depender dele.

### S2 — Restrição e unicidade da liquidação

Nenhuma função de saída aceita endereço de destino como parâmetro; os únicos destinatários são `contratante` e `prestador`, fixados na criação. Isso inclui a divisão igual, que usa a mesma liquidação de σ8. Como CONCLUIDO é absorvente, a liquidação não se repete.

### L1 — Vivacidade condicional

De cada estado não absorvente há ao menos uma transição habilitada:

| Estado | Transições disponíveis |
|---|---|
| CRIADO | σ1 ou σ7 (Δt1) |
| ACEITO | σ2 ou σ7 (Δt2) |
| FINANCIADO | σ3 ou σ7 (Δt3) |
| EM_EXECUCAO | σ4 ou σ7 (Δt3) |
| ENTREGUE | σ5, σ6 ou σ7 (Δt4) |
| EM_DISPUTA | σ8 (αa até τ_disp + Δt5; αa2 até τ_disp + Δt5 + Δt6) ou σ7 (divisão igual, depois disso) |

Em EM_DISPUTA, σ7 fica habilitado depois de τ_disp + Δt5 + Δt6, mesmo que nenhum árbitro decida. L1 passa a ser condicional a duas premissas (Capítulo 3): σ7 é acionado em até ε após cada prazo (H2) e as transferências do *token* às partes não revertem (H3). A premissa sobre a resposta do árbitro (H1) deixa de ser necessária.

---

## 2. Cobertura

### 2.1 Suíte de testes

| Arquivo | Testes | Finalidade |
|---|---:|---|
| `nominal.test.ts` | 7 | Caminho nominal CRIADO → CONCLUIDO |
| `matrizEstados.test.ts` | 52 | 51 células ∅ + meta-verificação 13/51/64 |
| `accessControl.test.ts` | 11 | Controle de acesso por ator, inclusive os árbitros fora das janelas |
| `watchdog.test.ts` | 17 | Δt1 a Δt4 e divisão igual em EM_DISPUTA (fronteira, eventos, `v` ímpar, entrada por Δt3) |
| `reentrancy.test.ts` | 6 | `nonReentrant` em σ5, σ7 (Δt4 e divisão igual) e σ8 e em σ2 (gancho do remetente) |
| `dispute.test.ts` | 34 | σ6, σ8, janelas exclusivas dos árbitros, prazos relativos muito grandes, depósito incompleto e validação do construtor (18 casos) |
| `fuzzS1.test.ts` | 1 | Teste de propriedade de S1: 300 campanhas × 20 passos contra modelo de referência (Seção 1.1) |
| `experimental/clonable.test.ts` | 3 | Ciclo nominal sobre o clone, independência de P, custo de criação |
| `experimental/clonableConformidade.test.ts` | 79 | Matriz δ (52), 13 transições (9), janelas dos árbitros (4), prazo relativo muito grande (1), acesso (2), fábrica (4), depósito incompleto e reentrância (7) sobre o clone |
| **Total** | **210** | |

### 2.2 Cobertura de código (`npx hardhat coverage`)

```
File                             |  % Stmts | % Branch |  % Funcs |  % Lines |
MellowProtocol.sol               |      100 |      100 |      100 |      100 |
MellowProtocolClonable.sol       |      100 |      100 |      100 |      100 |
MellowProtocolCloneFactory.sol   |      100 |      100 |      100 |      100 |
```

### 2.3 Cobertura da matriz δ

| | Células | Contrato principal | Clone |
|---|---:|---|---|
| Definidas (δ ≠ ∅) | 13 | 13 (`nominal`, `watchdog`, `dispute`) | 13 (`clonableConformidade`) |
| Indefinidas (δ = ∅) | 51 | 51 (`matrizEstados`) | 51 (`clonableConformidade`) |
| **Total** | **64** | **64** | **64** |

No clone, a guarda de estado é avaliada antes da guarda de ator e das janelas, que ficam no corpo da função; no contrato principal, a guarda de ator vem antes da de estado, e as janelas ficam no corpo. A matriz é exercida com o ator correto nos dois casos, de modo que a reversão observada é sempre `EstadoInvalido`.

---

## 3. Custo de gás e viabilidade econômica

### 3.0 Regras de gás da Polygon PoS (hardfork Chicago)

A rede local do Hardhat cobra o gás com a tabela do Ethereum. A Polygon PoS cobra de forma diferente o primeiro acesso a cada posição de armazenamento numa transação, desde o hardfork Chicago ([PIP-88](https://forum.polygon.technology/t/pip-88-cold-storage-and-precompile-gas-repricing/21897); na Amoy desde 14/05/2026 e na rede principal desde 21/05/2026, segundo a PIP):

| Constante | Ethereum (Hardhat) | Polygon (Chicago) |
|---|---:|---:|
| Primeira leitura de uma posição (SLOAD frio) | 2 100 | 5 460 |
| Primeira escrita de uma posição (SSTORE frio) | 2 100 | 2 940 |
| Reescrita de posição não nula (SSTORE_RESET_GAS − custo frio) | 2 900 | 2 060 |
| Reembolso por limpeza de posição | 4 800 | 3 960 |
| Reembolso por restauração de posição não nula | 2 800 | 1 960 |

A diferença foi encontrada na execução da Amoy (Seção 1.3): todas as transações custaram mais que na rede local, sempre em múltiplos exatos de 840. Duas verificações confirmam que a causa é essa e que vale também na rede principal:

1. **Mesmo gás na rede principal e na Amoy.** O gás mínimo da implantação do `MellowProtocol`, obtido por busca binária com `eth_call` e limite de gás fixo, é 1 784 587 no Hardhat e 1 793 827 tanto na rede principal da Polygon quanto na Amoy (19/12/2026).
2. **Recálculo exato.** [scripts/lib/chicago.ts](scripts/lib/chicago.ts) percorre o traço de cada transação do Hardhat opcode a opcode, confere que reproduz o `gasUsed` dele e recalcula o gás com as constantes do Chicago. Nas transações da Amoy com o `MockERC20` (três repetições dos dois ciclos), o gás de execução medido é igual ao recalculado, sem exceção.

Por isso as Seções 3.1 a 3.4 trazem o gás com as regras da Polygon (`REGRAS=chicago`). A coluna do Hardhat fica para comparação com as revisões anteriores. O acréscimo é de 13% a 18% nos ciclos (mais nos de inexecução, que não passam por σ4 nem σ6: essas duas funções gastam a maior parte do gás gravando as evidências em posições novas, cujo custo o Chicago quase não altera) e de 0,5% na implantação, que escreve poucas posições em relação ao custo do código.

### 3.1 Gás por função, medido por recibo

Reproduzir: `REGRAS=chicago npx hardhat run scripts/medirGasReal.ts` (sem `REGRAS`, o script devolve o gás do Hardhat).

| Função | Principal, Polygon | Principal, Hardhat | Clone, Polygon | Clone, Hardhat |
|---|---:|---:|---:|---:|
| Implantação (CIDv1 de 59 caracteres) | 1 793 851 | 1 784 611 | 174 208 | 174 208 |
| aceitar (σ1) | 48 172 | 44 812 | 53 129 | 49 769 |
| financiar (σ2) | 76 469 | 60 509 | 101 330 | 85 370 |
| iniciarExecucao (σ3) | 30 348 | 27 828 | 35 261 | 32 741 |
| confirmarEntrega (σ4, evidência de 22 caracteres) | 108 236 | 98 156 | 113 292 | 103 212 |
| confirmarEntrega (σ4, CIDv1 de 59 caracteres) | 155 218 | 143 458 | — | — |
| aprovarPagamento (σ5) | 71 050 | 58 450 | 76 033 | 63 433 |
| abrirDisputa (σ6, evidência de 11 caracteres) | 107 836 | 97 756 | 112 911 | 102 831 |
| abrirDisputa (σ6, CIDv1 de 59 caracteres) | 154 889 | 143 129 | — | — |
| acionarWatchdog (σ7, Δt3) | 59 173 | 52 453 | 64 223 | 57 503 |
| acionarWatchdog (σ7, Δt4) | 77 970 | 62 010 | — | — |
| acionarWatchdog (σ7, divisão igual em EM_DISPUTA) | 106 772 | 87 452 | 111 944 | 92 624 |
| executarDecisao (σ8, principal, decisão parcial) | 105 635 | 86 315 | 110 702 | 91 382 |
| executarDecisao (σ8, substituto, decisão parcial) | 105 767 | 86 447 | 110 847 | 91 527 |
| executarDecisao (σ8, principal, decisão integral) | 77 064 a 77 120 | 61 104 a 61 160 | 82 122 | 66 162 |
| **Ciclo nominal** | **334 275** | **289 755** | **379 045** | **334 525** |
| Ciclo com disputa, decisão parcial do principal | 476 696 | 415 376 | 526 625 | 465 305 |
| Ciclo com disputa, decisão parcial do substituto | 476 828 | 415 508 | 526 770 | 465 450 |
| **Ciclo com disputa, divisão igual (evidências curtas)** | **477 833** | **416 513** | **527 867** | **466 547** |
| Ciclo com disputa, decisão integral | 448 125 a 448 181 | 390 165 a 390 221 | — | — |
| Ciclo de inexecução (σ1 → σ3, Δt3, σ8 integral do principal) | 291 226 | 246 706 | 336 065 | 291 545 |
| Ciclo de inexecução sem decisão (σ1 → σ3, Δt3, divisão igual) | 320 934 | 273 054 | — | — |
| Ciclo via Δt4 | 341 195 | 293 315 | — | — |
| Ciclo nominal, evidência CIDv1 | 381 257 | 335 057 | — | — |
| Ciclo com disputa, evidências CIDv1, decisão parcial | 570 731 | 506 051 | — | — |
| Ciclo com disputa, evidências CIDv1, divisão igual (pior caso medido) | 571 868 | 507 188 | — | — |
| `approve` do token (fora de Σ, prévio a σ2) | 46 785 | 45 945 | 46 785 | 45 945 |

A criação do clone não muda com o Chicago porque não escreve armazenamento: P vai anexado ao código do clone.

### 3.2 Conversão para BRL

`C_BRL = G × P_gas × 10⁻⁹ × P_POL × P_USD/BRL`, com:

- `P_gas` = **328,79 Gwei**, mediana dos 30 fechamentos diários entre 10/09/2026 e 09/10/2026, API de histórico da Owlracle (*timeframe* de 1 dia, 30 *candles*), consulta de 10/10/2026. A resposta está arquivada em [scripts/out/owlracle_2026-10-10.json](scripts/out/owlracle_2026-10-10.json), da qual a mediana pode ser recalculada (maior fechamento da janela: 415,79 Gwei).
- `P_POL` = US$ 0,1020, fechamento de 10/10/2026 nos dados históricos do CoinGecko (datas em UTC). A Owlracle não devolve o preço do token.
- `P_USD/BRL` = R$ 4,9892, PTAX de venda de 09/10/2026 (último dia útil anterior à consulta), Banco Central do Brasil.

Os valores de agosto (374,86 Gwei, US$ 0,1091 e R$ 5,1625) foram usados até a revisão 3 e não são mais adotados.

| Cenário | Gás (Polygon) | Custo | % do teto (R$ 3,00) | Gás (Hardhat) |
|---|---:|---:|---:|---:|
| Nominal | 334 275 | R$ 0,0559 | 1,86% | 289 755 |
| Via Δt4 | 341 195 | R$ 0,0571 | 1,90% | 293 315 |
| Inexecução, decisão do principal | 291 226 | R$ 0,0487 | 1,62% | 246 706 |
| Inexecução, divisão igual | 320 934 | R$ 0,0537 | 1,79% | 273 054 |
| Disputa, decisão parcial | 476 696 | R$ 0,0798 | 2,66% | 415 376 |
| Disputa, decisão do substituto | 476 828 | R$ 0,0798 | 2,66% | 415 508 |
| Disputa, divisão igual | 477 833 | R$ 0,0800 | 2,67% | 416 513 |
| Nominal, CIDv1 | 381 257 | R$ 0,0638 | 2,13% | 335 057 |
| Disputa com divisão igual, CIDv1 | 571 868 | R$ 0,0957 | 3,19% | 507 188 |
| Implantação + `approve` + nominal, CIDv1 | 2 221 893 | R$ 0,3718 | 12,39% | 2 165 613 |
| Implantação + `approve` + disputa com divisão igual, CIDv1 | 2 412 504 | R$ 0,4037 | 13,46% | 2 337 744 |

Preço do gás que levaria cada caso ao teto, mantidas as cotações: ≈ 2 444 Gwei (implantação + `approve` + disputa com divisão igual e CIDv1, 7,4 × a mediana), ≈ 10 308 Gwei (disputa com divisão igual e CIDv1, 31,4 ×), ≈ 17 635 Gwei (nominal com evidência curta, 53,6 ×). Como o gás não depende de `v`, o caso conservador fica abaixo de 1,5% para qualquer serviço a partir de cerca de R$ 27,00 com o `MockERC20` (R$ 28,25 com o BRL1, o token real mais caro da Seção 3.4). "Ciclo completo" é a sequência de eventos de Σ de CRIADO a um estado absorvente, com uma evidência por chamada de σ4 e σ6; implantação e `approve` ficam fora de Σ e entram na leitura conservadora. O critério 3 é satisfeito nas duas leituras.

### 3.3 Implantação e padrões de clone

| Padrão | Gás de criação | Criação + ciclo com disputa | Custo por acordo |
|---|---:|---:|---:|
| `MellowProtocol` completo (CIDv1 de 59 caracteres) | 1 793 851 | 2 270 547 | R$ 0,3799 |
| `Clones.clone` sem argumentos (não funcional) | 63 797 | — | — |
| `MellowProtocolClonable` via `cloneWithImmutableArgs` | 174 208 | 700 833 | R$ 0,1173 |

Valores com as regras da Polygon. "Ciclo com disputa" nesta tabela é o de decisão parcial do principal, com evidências curtas. A implantação completa cresce em degraus de cerca de 22 400 de gás a cada 32 caracteres de `cidSpec` além de 31 (medido de 11 a 128 caracteres, na revisão 2, com as regras do Hardhat). O clone funcional reduz a criação em 90,3%, mas decodifica P a cada chamada (ciclo nominal +13,4%, ciclo com disputa +10,5%); por acordo, a economia é de 69,1%. Com as regras do Hardhat, os mesmos números eram 90,2%, +15,5%, +12,0% e 70,9%.

### 3.4 Comparação de tokens de custódia (fork da Polygon PoS)

As medições das Seções 3.1 a 3.3 usam o `MockERC20`, um ERC-20 mínimo. Os tokens estáveis reais têm código maior (proxy, lista de bloqueio, pausa, papéis), e cada chamada a eles custa mais. Para medir esse acréscimo, os mesmos ciclos rodam numa bifurcação (*fork*) da Polygon PoS no bloco 99 300 000 (19/12/2026, 04:45 UTC), que executa o código implantado de cada token:

- **USDC** nativo, `0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359`, 6 casas;
- **BRZ**, `0x4ed141110f6eeeaba9a1df36d8c26f684d2475dc`, 18 casas;
- **BRL1**, `0x5C067C80C00eCd2345b05E83A3e758eF799C40B5`, 18 casas.

Reproduzir: `FORK=1 POLYGON_RPC_URL=<RPC com estado histórico> TOKEN=todos REGRAS=chicago npx hardhat run scripts/medirGasReal.ts`. Saída em [scripts/out/comparacaoTokens_chicago.json](scripts/out/comparacaoTokens_chicago.json); sem `REGRAS`, o gás do Hardhat vai para [scripts/out/comparacaoTokens.json](scripts/out/comparacaoTokens.json).

**Método.** Cada ciclo usa um acordo novo, com carteiras novas e o contratante com exatamente `v`, como na medição de referência. Nos tokens reais, esse saldo inicial é gravado diretamente no armazenamento do token (`hardhat_setStorageAt`); o gás das transações medidas não depende de como o saldo foi criado. O `MockERC20` roda no mesmo fork e com as mesmas carteiras novas, e reproduz exatamente os valores da Seção 3.1, o que confirma que o cenário é o mesmo. O fork executa o código real dos tokens na EVM do Hardhat; o gás é então recalculado com as regras da Polygon (Seção 3.0).

**Gás por operação que chama o token**, com as regras da Polygon (acréscimo sobre o `MockERC20` entre parênteses). σ1, σ3, σ4 e σ6 não chamam o token e têm o mesmo gás nos quatro casos.

| Operação | MockERC20 | USDC | BRZ | BRL1 |
|---|---:|---:|---:|---:|
| `approve` | 46 785 | 66 357 (+19 572) | 77 729 (+30 944) | 61 076 (+14 291) |
| σ2 `financiar` (`transferFrom`) | 76 469 | 99 307 (+22 838) | 111 181 (+34 712) | 125 147 (+48 678) |
| σ5 `aprovarPagamento` (1 transferência) | 71 050 | 92 038 (+20 988) | 102 005 (+30 955) | 116 496 (+45 446) |
| σ7 em Δt4 (1 transferência) | 77 970 | 98 958 (+20 988) | 108 925 (+30 955) | 123 416 (+45 446) |
| σ8 integral ao contratante (1 transferência) | 77 064 | 98 052 (+20 988) | 108 019 (+30 955) | 122 510 (+45 446) |
| σ8 parcial (2 transferências) | 105 635 | 129 031 (+23 396) | 143 641 (+38 006) | 162 263 (+56 628) |
| σ7 divisão igual (2 transferências) | 106 772 | 130 168 (+23 396) | 144 742 (+37 970) | 163 364 (+56 592) |

**Gás por ciclo**, com as regras da Polygon.

| Ciclo | MockERC20 | USDC | BRZ | BRL1 |
|---|---:|---:|---:|---:|
| Nominal | 334 275 | 378 101 (+43 826) | 399 942 (+65 667) | 428 399 (+94 124) |
| Via Δt4 | 341 195 | 385 021 (+43 826) | 406 862 (+65 667) | 435 319 (+94 124) |
| Inexecução, decisão do principal | 291 226 | 335 052 (+43 826) | 356 893 (+65 667) | 385 350 (+94 124) |
| Inexecução, divisão igual | 320 934 | 367 168 (+46 234) | 393 616 (+72 682) | 426 204 (+105 270) |
| Disputa, decisão parcial | 476 696 | 522 930 (+46 234) | 549 414 (+72 718) | 582 002 (+105 306) |
| Disputa, divisão igual | 477 833 | 524 067 (+46 234) | 550 515 (+72 682) | 583 103 (+105 270) |
| Disputa com divisão igual, CIDv1 | 571 868 | 618 102 (+46 234) | 644 550 (+72 682) | 677 138 (+105 270) |

**Custo por acordo no caso conservador** (implantação + `approve` + pior ciclo, com as cotações da Seção 3.2):

| Token | Implantação | `approve` | Pior ciclo | Total | Custo | % do teto | Total (Hardhat) |
|---|---:|---:|---:|---:|---:|---:|---:|
| MockERC20 | 1 793 851 | 46 785 | 571 868 | 2 412 504 | R$ 0,4037 | 13,46% | 2 337 744 |
| USDC | 1 793 863 | 66 357 | 618 102 | 2 478 322 | R$ 0,4147 | 13,82% | 2 373 322 |
| BRZ | 1 793 911 | 77 729 | 644 550 | 2 516 190 | R$ 0,4210 | 14,03% | 2 387 670 |
| BRL1 | 1 793 899 | 61 076 | 677 138 | 2 532 113 | R$ 0,4237 | 14,12% | 2 406 953 |

A implantação varia em poucas dezenas de gás entre os tokens porque o endereço do token e `v` entram no calldata do construtor, e bytes nulos custam menos que os demais. Isolado, o pior ciclo custa R$ 0,1034 (USDC), R$ 0,1078 (BRZ) e R$ 0,1133 (BRL1). Os tokens reais leem mais posições de armazenamento a cada chamada (implementação do proxy, pausa, listas de bloqueio), e por isso o Chicago pesa mais neles: com as regras do Hardhat, o acréscimo do BRL1 no ciclo nominal era de 53 804 de gás. O token real mais caro acrescenta cerca de 5% ao custo por acordo, e o critério 3 continua satisfeito com folga em todos os casos.

### 3.5 Comparação entre redes

As Seções 3.1 a 3.4 medem o custo só na Polygon PoS. Para saber se o critério 3 depende dessa escolha, o mesmo ciclo foi medido em mais quatro redes compatíveis com a EVM, com o USDC nativo de cada uma: Ethereum, Arbitrum One, OP Mainnet e Base. Os forks são de blocos do mesmo instante, 19/12/2026 por volta de 04:45 UTC:

| Rede | Bloco do fork | USDC nativo |
|---|---:|---|
| Polygon PoS | 99 300 000 | `0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359` |
| Ethereum | 26 662 102 | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` |
| Arbitrum One | 534 675 055 | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` |
| OP Mainnet | 161 028 372 | `0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85` |
| Base | 72 325 731 | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |

Os endereços foram conferidos na lista de contratos do USDC publicada pela Circle. Reproduzir:

```bash
FORK=1 REDE=<rede> <REDE>_RPC_URL=<RPC com estado histórico> TOKEN=todos npx hardhat run scripts/medirGasReal.ts
FORK=1 REDE=<rede> <REDE>_RPC_URL=... npx hardhat run scripts/conferirRegrasGas.ts
<REDE>_RPC_URL=... npx hardhat run scripts/precoGasRedes.ts        # as cinco redes; REDES=a,b para algumas
FORK=1 REDE=<arbitrum|optimism|base> <REDE>_RPC_URL=... npx hardhat run scripts/taxaL1.ts
npx hardhat run scripts/custoRedes.ts
```

Saídas em `scripts/out/`: `comparacaoRedes_<rede>.json`, `conferenciaRegras_<rede>.json`, `precoGasRedes.json`, `taxaL1_<rede>.json` e `custoRedes.json`. Os RPCs públicos usados foram `eth.drpc.org`, `arbitrum-one.public.blastapi.io`, `mainnet.optimism.io` (e `optimism.gateway.tenderly.co` no fork), `mainnet.base.org` (e `base-rpc.publicnode.com` no fork) e `polygon.drpc.org`.

**Regras de gás.** Na Polygon, o Hardhat não cobra como a rede (Seção 3.0). Nas outras quatro, `conferirRegrasGas.ts` compara o gás mínimo da implantação do `MellowProtocol` no fork com o da própria rede, no mesmo bloco, por busca binária com `eth_call`:

| Rede | Hardhat | Rede | Diferença |
|---|---:|---:|---:|
| Ethereum | 1 783 747 | 1 783 747 | 0 |
| OP Mainnet | 1 783 747 | 1 783 747 | 0 |
| Base | 1 783 747 | 1 783 747 | 0 |
| Arbitrum One | 1 783 747 | 1 790 063 | +6 316 |

O `eth_estimateGas` das redes devolve 1 799 071, com cerca de 15 mil de margem, e por isso não serve para a comparação. Na Arbitrum, o gás da rede inclui a parcela de dados na Ethereum. O `NodeInterface` estima essa parcela em 6 946, que é 6 316 com a margem de 10% que ele acrescenta. Conclui-se que a execução é cobrada como no Hardhat, mas por inferência, sem medição direta. Nas quatro redes, portanto, o gás medido no fork já é o da rede, sem recálculo. A Ethereum vai mudar a tabela de gás no hardfork Glamsterdam, previsto para 26/01/2027, depois do bloco medido.

**Gás com o USDC nativo:**

| Rede | Implantação | `approve` | Nominal | Pior ciclo (disputa com divisão igual, CIDv1) | Conservador (implantação + `approve` + pior ciclo) |
|---|---:|---:|---:|---:|---:|
| Polygon PoS (Chicago) | 1 793 863 | 66 357 | 378 101 | 618 102 | 2 478 322 |
| Ethereum | 1 784 623 | 55 558 | 313 809 | 533 739 | 2 373 920 |
| Arbitrum One, OP Mainnet e Base | 1 784 623 | 55 437 | 313 421 | 533 262 | 2 373 322 |

O USDC da Ethereum é uma versão anterior do contrato do token, e cada chamada a ele custa poucas centenas de gás a mais. As três L2 usam o mesmo código do USDC e dão o mesmo gás.

**Preço do gás, tempo de bloco e finalidade.** `precoGasRedes.ts` aplica o mesmo método às cinco redes e à mesma janela da Seção 3.2. Para cada um dos 30 dias de 10/09 a 09/10/2026, toma o último bloco até 23:59:59 UTC e lê, com `eth_feeHistory`, a taxa base e a gorjeta no percentil 50 dos 20 blocos que terminam nele. A mediana desses 20 valores é o preço do dia, e o preço adotado é a mediana dos 30 dias. Na Arbitrum não há gorjeta, e a taxa base é lida dos próprios blocos, porque os RPCs públicos não respondem ao `eth_feeHistory` em blocos antigos. O tempo médio de bloco é o intervalo da janela dividido pelo número de blocos.

| Rede | Mediana (Gwei) | Faixa dos 30 dias (Gwei) | Tempo médio de bloco na janela | Finalidade, segundo a documentação da rede |
|---|---:|---:|---:|---|
| Polygon PoS | 327,76 | 292,51 – 649,89 | 1,50 s | Determinística em 2 a 5 s, por *milestones* (Heimdall v2) |
| Ethereum | 0,0848 | 0,0494 – 1,8821 | 12,05 s | Duas épocas (64 blocos), cerca de 13 min |
| Arbitrum One | 0,0200 | 0,0200 – 0,0201 | 0,264 s | Suave ao ser sequenciada; definitiva quando o lote publicado na Ethereum é finalizado (lotes a cada poucos minutos) |
| OP Mainnet | 0,000000811 | 0,00000042 – 0,0001 | 2,00 s | Quando o lote publicado na Ethereum é finalizado, de 15 a 30 min |
| Base | 0,0060 | 0,0060 – 0,0061 | 2,00 s | Lote na Ethereum em cerca de 2 min e finalizado em cerca de 20 min |

Na Polygon, o preço calculado da cadeia (327,76 Gwei) fica a 0,3% do valor da Owlracle adotado na Seção 3.2 (328,79 Gwei). A Base passou a produzir blocos a cada 200 ms em 05/11/2026 (upgrade Denim), depois da janela. A finalidade é a da camada de liquidação; para retirar valores de uma L2 para a Ethereum há prazos próprios, de dias, que não afetam o protocolo, porque o USDC é emitido nativamente em cada rede. Fontes: [Polygon](https://docs.polygon.technology/pos/concepts/finality/finality/), [Ethereum](https://ethereum.org/en/developers/docs/consensus-mechanisms/pos/), [Arbitrum](https://docs.arbitrum.io/how-arbitrum-works/inside-arbitrum-nitro), [OP](https://docs.optimism.io/op-stack/transactions/transaction-finality), [Base](https://docs.base.org/base-chain/network-information/transaction-finality) e [Base, Denim](https://docs.base.org/upgrades/denim/overview).

**Taxa de dados na L1.** Nos rollups, cada transação paga também pela publicação dos seus dados na Ethereum. O fork não cobra essa taxa. `taxaL1.ts` executa no fork o ciclo nominal (σ1 a σ5) e o caso conservador (implantação, `approve`, σ1 a σ4, σ6 e σ7 com divisão igual, com evidências CIDv1). Em seguida, serializa cada transação de novo com o `chainId` da rede principal e consulta o oráculo da própria rede em cada um dos 30 blocos diários:

- OP Mainnet e Base: `GasPriceOracle` (`0x420…0F`), `getL1Fee` com a transação serializada e `getOperatorFee` com o gás usado;
- Arbitrum One: `NodeInterface` (`0x…C8`), `gasEstimateL1Component`, multiplicado pela taxa base da L2. É a estimativa entregue às carteiras e inclui margem, e por isso superestima a taxa.

| Rede | Nominal (ETH) | Conservador (ETH) |
|---|---:|---:|
| Arbitrum One | 0,0000000272 | 0,000000214 |
| OP Mainnet | 0,00000000638 | 0,0000000643 |
| Base | 0,00000000462 | 0,0000000460 |

Valores na mediana dos 30 dias. A taxa de operador foi zero nas duas redes da OP Stack.

**Custo em reais.** `custoRedes.ts` soma o gás de execução ao preço da rede e a taxa de L1 e converte o total para reais. A conversão usa o ETH a US$ 2.504,31 e o POL a US$ 0,1020, fechamentos de 10/10/2026 no CoinGecko (respostas em `scripts/out/coingecko_*_2026-10-10.json`), e a PTAX de R$ 4,9892.

| Rede | Nominal | % do teto | Conservador | % do teto | Preço do gás que leva o conservador ao teto | Dias da janela acima desse preço |
|---|---:|---:|---:|---:|---:|---:|
| Polygon PoS | R$ 0,0631 | 2,10% | R$ 0,4133 | 13,78% | 2 379 Gwei (7,3 ×) | 0 |
| Ethereum | R$ 0,3325 | 11,08% | **R$ 2,5152** | **83,84%** | 0,101 Gwei (1,2 ×) | **14** |
| Arbitrum One | R$ 0,0787 | 2,62% | R$ 0,5960 | 19,87% | 0,101 Gwei (5,1 ×) | 0 |
| OP Mainnet | R$ 0,0001 | 0,00% | R$ 0,0008 | 0,03% | 0,101 Gwei | 0 |
| Base | R$ 0,0236 | 0,79% | R$ 0,1785 | 5,95% | 0,101 Gwei (16,9 ×) | 0 |

Com os preços medianos, as cinco redes cumprem o critério 3, inclusive no caso conservador. A Ethereum é a exceção em robustez. O caso conservador fica a 16% do teto, e o preço que o leva ao teto, 0,101 Gwei, foi superado em 14 dos 30 dias da janela. No dia mais caro (1,88 Gwei), custaria cerca de R$ 56. O ciclo nominal na Ethereum passaria do teto acima de 0,765 Gwei, o que aconteceu em 3 dias. Nas L2, a taxa de L1 é menor que 1% do custo, exceto na OP Mainnet, onde o gás de execução é quase gratuito e a taxa de L1 é praticamente o custo todo. O custo depende do preço do gás de cada rede, e não da carga de dados.

**Limites desta comparação.** O preço é a mediana de 20 blocos no fechamento de cada dia, uma amostra, e não a média de todos os blocos. Nas L2 o preço ficou no piso da rede quase toda a janela, e por isso a amostra pouco importa; na Ethereum e na Polygon, um pico durante o dia pode não aparecer. Na Arbitrum, a execução igual à do Hardhat é inferida da parcela de L1, e a taxa de L1 vem de uma estimativa com margem. As cotações são de um único dia. A Glamsterdam muda o gás da Ethereum a partir de 26/01/2027.

### 3.6 Comparação com a custódia arbitrável do Kleros

O Kleros mantém uma custódia de ERC-20 com árbitro, a `MultipleArbitrableTokenTransaction`, no repositório `kleros/kleros-interaction`. Os arquivos foram copiados sem alteração para [contracts/comparadores/kleros](contracts/comparadores/kleros) (commit `faf6faa`, licença MIT; origem em [ORIGEM.md](contracts/comparadores/kleros/ORIGEM.md)). Eles são compilados com o solc 0.4.24, a versão declarada pelo contrato, com o mesmo otimizador do MellowProtocol, e medidos por `scripts/compararKleros.ts` no ambiente da Seção 3.4: fork da Polygon PoS no bloco 99 300 000, USDC nativo, v = 1.000 USDC, carteiras novas por cenário e gás recalculado com as regras do Chicago.

```bash
FORK=1 POLYGON_RPC_URL=... REGRAS=chicago npx hardhat run scripts/compararKleros.ts   # scripts/out/comparacaoKleros_chicago.json
FORK=1 POLYGON_RPC_URL=... npx hardhat run scripts/compararKleros.ts                  # regras do Hardhat: comparacaoKleros.json
```

A disputa é decidida pelo `CentralizedArbitrator` do mesmo repositório, no lugar da corte da Kleros. Os prazos da custódia seguem os dos acordos medidos: `timeoutPayment` de 25 dias (τ_exec + Δt_insp) e `feeTimeout` de 7 dias (Δt5). Antes das medições, uma transação de aquecimento cria a primeira transação da custódia, que grava pela primeira vez o tamanho da lista e custaria cerca de 18 mil de gás a mais. Ao final de cada cenário, o script confere que a custódia não ficou com saldo.

**Equivalência dos cenários e gás** (regras da Polygon; reais com as cotações da Seção 3.2, 328,79 Gwei, US$ 0,1020 e R$ 4,9892):

| Cenário | Transações no Kleros | Kleros | MellowProtocol (USDC, sem implantação) | MellowProtocol |
|---|---|---:|---|---:|
| Liberação normal | `approve`, `createTransaction`, `pay` | 433 740 (R$ 0,0726) | `approve` + nominal | 444 458 (R$ 0,0744) |
| Liberação por prazo | `approve`, `createTransaction`, `executeTransaction` | 457 265 (R$ 0,0765) | `approve` + via Δt4 | 451 378 (R$ 0,0755) |
| Inexecução | `approve`, `createTransaction`, `payArbitrationFeeBySender`, `timeOutBySender` | 571 846 (R$ 0,0957) | `approve` + inexecução com decisão do principal | 401 409 (R$ 0,0672) |
| Disputa, decisão integral | `approve`, `createTransaction`, as duas taxas, `giveRuling` | 901 596 (R$ 0,1509) | `approve` + disputa com σ8 integral¹ | 558 308 (R$ 0,0934) |
| Disputa, divisão | `approve`, `createTransaction`, as duas taxas, `giveRuling(0)` | 930 017 (R$ 0,1556) | `approve` + disputa com decisão parcial | 589 287 (R$ 0,0986) |
| Implantação | custódia, uma vez para várias transações | 2 246 295 (R$ 0,3759) | um contrato por acordo | 1 793 863 (R$ 0,3002) |

¹ Derivado da Seção 3.4: o ciclo de disputa com decisão parcial, trocando o σ8 parcial (129 031) pelo σ8 integral (98 052).

Com as regras do Hardhat, os cinco cenários do Kleros custam 344 700, 364 865, 446 686, 715 116 e 737 657, e a custódia 2 238 735.

**Leitura.** Sem disputa, os dois custam praticamente o mesmo: o MellowProtocol custa 2,5% mais na liberação normal e 1,3% menos na liberação por prazo. Com disputa, o Kleros custa de 58% a 61% mais gás, porque as duas partes depositam a taxa de arbitragem em transações separadas e o contrato guarda mais estado por transação. A diferença está na implantação. A custódia do Kleros é implantada uma vez e atende a muitas transações, enquanto o MellowProtocol implanta um contrato por acordo. Por acordo, contando a implantação, o MellowProtocol custa mais: R$ 0,3745 no ciclo nominal, contra R$ 0,0726 do Kleros com a custódia já implantada. O contrato por acordo é o preço do isolamento (cada acordo tem o próprio saldo, os próprios prazos e os próprios árbitros). O clone da Seção 3.3 reduz a criação para 174 208 de gás.

**Taxa de arbitragem.** O gás não é o custo dominante numa disputa no Kleros. Na corte geral da Kleros na Gnosis (`KlerosLiquid`, `0x9C1dA9A04925bDfDedf0f6421bC7EEa8305F9002`), a taxa é de 12 xDAI por jurado, com o mínimo de 3, ou seja, 36 xDAI por rodada. A leitura foi feita no bloco 48 692 618 (10/10/2026, 23:59:55 UTC), e a taxa é igual à de 27/12/2026, conforme a KIP-80. Com o xDAI a US$ 1, são cerca de R$ 179,61, 60 vezes o teto, depositados por cada parte, com reembolso à vencedora. No MellowProtocol, a remuneração dos árbitros fica fora do contrato e não entra no gás.

**Comportamentos sem equivalente no Kleros:**

- **Árbitro omisso.** Depois que as duas partes pagam a taxa, a custódia não tem prazo para a decisão, e o valor fica retido até o árbitro decidir. No MellowProtocol, o substituto e a divisão igual encerram EM_DISPUTA em tempo limitado (L1 sem a premissa H1).
- **Inexecução sem disputa.** Não há devolução ao pagador por prazo. O prazo de pagamento (`timeoutPayment`) libera o valor ao recebedor. Para recuperar o valor, o pagador precisa abrir uma disputa e depositar a taxa de arbitragem. No MellowProtocol, o Δt3 leva o acordo à disputa sem depósito.

**Ameaças à validade:**

- Compiladores diferentes (0.4.24 contra 0.8.20, com `viaIR`). Parte da diferença vem do compilador, e não do desenho, e pode favorecer qualquer um dos dois: o 0.8 verifica estouro aritmético, e o 0.4.24 não tem `viaIR`.
- Árbitro centralizado em vez da corte da Kleros. O gás da decisão real inclui sorteio, votos e recursos dos jurados, pagos por outros atores. O `giveRuling` medido é o mínimo.
- Implantação hipotética. A custódia do Kleros é usada na Ethereum e na Gnosis, e não na Polygon; a medição põe os dois no mesmo ambiente.
- Equivalência aproximada. Os dois contratos não têm os mesmos estados. A inexecução no Kleros termina sem decisão, por omissão do recebedor, e no MellowProtocol passa pelo árbitro; a decisão integral do MellowProtocol é derivada, e não medida.
- Valor e token únicos (1.000 USDC). O gás não depende de v, mas depende do token (Seção 3.4).


---

## 4. Auditoria estática (Slither 0.11.6)

```
slither . --exclude-dependencies --filter-paths contracts/comparadores
```

Resultado (revisão 5, 19/12/2026): **24 contratos analisados, 12 achados, nenhum de severidade Alta ou Média.**

Na revisão 7 (27/12/2026), com os contratos de comparação do Kleros no projeto, são 31 contratos analisados. Os de `contracts/comparadores` ficam fora do filtro, porque são cópias de terceiros que não fazem parte do protocolo. Os 12 achados do protocolo são os mesmos, e aparece um 13º, informacional (`solc-version`: "solc-0.4.24 is an outdated solc version"), que é sobre o compilador dos contratos de comparação e o filtro de caminhos não remove.

A primeira execução apontou 12 achados. Cinco foram corrigidos: `missing-zero-check` (3, nos mocks, com `DestinoInvalido`), `unindexed-event-address` (1, `DisputaResolvida` com endereços indexados) e `reentrancy-benign` (1, em `MaliciousERC20._update`). Restaram 7; a inclusão dos contratos experimentais acrescentou uma ocorrência de `timestamp`, totalizando 8. A revisão 5 acrescentou quatro ocorrências de `timestamp`: a verificação `t0 < τ_aceite` no construtor e na fábrica e as janelas dos árbitros em `executarDecisao`, no contrato principal e no clone.

| Severidade | Detector (ocorrências) | Local | Justificativa |
|---|---|---|---|
| Baixa | `timestamp` (6) | `acionarWatchdog` e `executarDecisao` em `MellowProtocol` e `MellowProtocolClonable`; construtor de `MellowProtocol`; `MellowProtocolCloneFactory.criarInstancia` | Mecanismo dos *watchdogs*, das janelas dos árbitros e da verificação de t0 < τ_aceite; manipulação da ordem de segundos frente a prazos de dias. |
| Baixa | `reentrancy-benign` (1) | `ReentrancyExploiter._tentarReentrar` | Grava o resultado da própria tentativa de ataque, lido pelos testes. |
| Informacional | `pragma` (1) | Projeto e dependências OpenZeppelin | Versões distintas entre o projeto (0.8.20 fixo) e as dependências. |
| Informacional | `solc-version` (1) | Todos os `.sol` | Alerta genérico sobre 0.8.20; versão fixada pelo roteiro. |
| Informacional | `low-level-calls` (3) | `MaliciousERC20._update`, `ReentrancyExploiter.executar` e `._tentarReentrar` | Mecanismo do teste de reentrância. |

---

## 5. Critério de sucesso consolidado

| # | Condição | Status |
|---|---|---|
| 1 | S1, S2, L1 verificáveis por inspeção | ✅ L1 condicional às premissas H2 e H3 do Capítulo 3 |
| 2 | Cobertura ≥ 95% das arestas de δ | ✅ 64/64 células e 100% de código, no contrato principal e no clone |
| 3 | Custo do ciclo completo ≤ R$ 3,00 | ✅ Com as regras de gás da Polygon: R$ 0,0957 no pior ciclo medido (disputa com divisão igual, CIDv1) e R$ 0,4037 com implantação e `approve`; com tokens reais (Seção 3.4), até R$ 0,1133 e R$ 0,4237 (BRL1). Nas outras quatro redes, com o USDC (Seção 3.5), o caso conservador vai de R$ 0,0008 (OP Mainnet) a R$ 2,5152 (Ethereum, que passa do teto em 14 dos 30 dias da janela) |
| 4 | Zero alertas Alta/Média no Slither | ✅ 12 achados Baixa/Informacional no protocolo |

---

## 6. Pendências classificadas

### Resolvidas na revisão 7
- Custo medido em mais quatro redes (Ethereum, Arbitrum One, OP Mainnet e Base), com regras de gás conferidas contra cada rede, preço do gás pelo mesmo método, taxa de L1 pelos oráculos dos rollups e conversão para reais.
- Comparação de gás com a custódia arbitrável do Kleros no mesmo ambiente, com equivalência dos cenários e os comportamentos sem equivalente.
- Taxa da corte geral da Kleros lida no contrato na data das cotações (10/10/2026).

### Resolvidas na revisão 6
- Gás medido com o USDC, o BRZ e o BRL1 reais, num fork da Polygon PoS com bloco fixo.
- H3 testada com o código real do USDC e do BRZ (bloqueio de parte, bloqueio do contrato e pausa).
- Controles administrativos dos três tokens registrados, inclusive o registro de acesso do BRL1.
- `cicloAmoy.ts` com saldos normalizados, repetições, USDC de teste, taxas explícitas e registro da execução.
- Execução na Amoy com o `MockERC20` (três repetições), igual ao gás recalculado com as regras da Polygon.
- Execução na Amoy com o USDC de teste (três repetições), igual ao USDC da rede principal no fork com as regras da Polygon.
- Gás recalculado com as regras do hardfork Chicago em todas as medições (Seções 3.0 a 3.4).

### Resolvidas na revisão 5
- Saída garantida de EM_DISPUTA (árbitro substituto e divisão igual); L1 sem a premissa H1.
- Árbitros verificados em relação às partes e entre si.
- Premissas `t0 < τ_aceite`, `Δt_insp > 0` e `αc ≠ αp` verificadas no construtor e na fábrica.
- Medição do clone com saldos iniciais zerados; ciclo de inexecução medido diretamente.
- Guardas de prazo sem soma sujeita a estouro.
- Modelo do UPPAAL verificado sem a premissa H1 (13 consultas satisfeitas; sensibilidade com T_max − 1).
- Slither reexecutado (12 achados).

### Resolvidas nas revisões anteriores
- Chave da API retirada do código (falta revogar a chave antiga).
- Metodologia única para `P_gas` (mediana de 30 dias).
- Validação completa da variante clonável (matriz, transições, acesso, fábrica, S1, reentrância, cobertura).
- Gás do ciclo sobre o clone medido e incluído em `scripts/medirGasReal.ts`.

### Pendências
- Revogar a chave antiga da Owlracle.

As pendências de PTAX, fonte de `P_POL` e arquivamento da resposta da Owlracle foram resolvidas na revisão 4, com as cotações de 10/10/2026 e a resposta arquivada em `scripts/out/`.

### Limitações declaradas e trabalhos futuros
- **Regras de gás da Polygon por recálculo:** o gás com as regras da Polygon vem do traço do Hardhat recalculado com as constantes do Chicago. O recálculo foi conferido contra a Amoy no `MockERC20` e no USDC de teste e contra a rede principal na implantação; no BRZ e no BRL1 (Seção 3.4), que não têm versão na Amoy, não há conferência direta transação a transação. Uma mudança futura na tabela de gás da Polygon altera os valores, e o recálculo precisa acompanhá-la.
- **Controles do emissor do token:** USDC, BRZ e BRL1 podem bloquear endereços ou pausar transferências (Seção 1.4). Nesses casos o valor fica retido no contrato até a ação do emissor, e L1 não vale. A escolha do token é, portanto, parte da confiança exigida das partes.
- **Adoção do clone como implementação de referência:** a variante está validada pela mesma suíte, mas encarece cada chamada e altera o mapeamento de P (de `immutable` para argumentos anexados ao clone) estabelecido na rastreabilidade do Capítulo 3. A migração é trabalho futuro.
- **Independência dos árbitros:** o contrato verifica apenas que αa e αa2 são endereços distintos das partes e entre si. Uma parte pode indicar um endereço que controla; a conferência dos árbitros antes de σ1 e σ2 cabe às partes.
- **Incentivo criado pela divisão igual:** a parte que espera uma decisão desfavorável pode preferir o desfecho padrão e tentar subornar os dois árbitros para que não decidam. A divisão igual garante a saída de EM_DISPUTA, mas não a justiça do desfecho; o custo desse ataque cresce com o número de árbitros que precisam ser cooptados.
- **Comparação de custo com escrows existentes:** o gás foi comparado com a custódia do Kleros (Seção 3.6). A comparação com os demais trabalhos e a discussão cabem aos Capítulos 2 e 5.
- **Rede de implantação:** o critério 3 vale com folga na Polygon PoS e nas três L2 medidas. Na Ethereum, o caso conservador depende do preço do gás do dia (Seção 3.5).

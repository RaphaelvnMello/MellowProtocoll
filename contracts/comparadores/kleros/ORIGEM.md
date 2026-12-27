# Custódia arbitrável do Kleros (comparador)

Cópia sem alterações dos arquivos de `contracts/standard/arbitration/` do repositório
[kleros/kleros-interaction](https://github.com/kleros/kleros-interaction), commit
`faf6faa53d39a106837f8ca22f12d2ae5227bd41` (12/02/2024), licença MIT:

- `MultipleArbitrableTokenTransaction.sol`: custódia de ERC-20 com árbitro (Solidity ^0.4.24);
- `CentralizedArbitrator.sol`: árbitro centralizado do mesmo repositório, usado para decidir a disputa sem a Kleros real;
- `Arbitrator.sol`, `Arbitrable.sol` e `IArbitrable.sol`: interfaces de que os dois dependem.

O `ERC20.sol` importado vem do pacote `openzeppelin-solidity` 1.12.0, a versão declarada no
`package.json` do repositório de origem. Os arquivos são compilados com solc 0.4.24 e o
otimizador nas mesmas configurações do MellowProtocol (200 execuções) e servem apenas à
comparação de gás de `scripts/compararKleros.ts`. Não fazem parte do protocolo.

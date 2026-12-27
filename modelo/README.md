# Modelo temporizado para o UPPAAL

- `mellow_uppaal.xml`: autômato temporizado M_τ do Capítulo 3, com as consultas de S1, S2 e L1 embutidas (seção `<queries>`). A premissa H2 (σ7 é incluído em até `EPS` após o vencimento) entra como invariante de localização; não há premissa sobre a resposta dos árbitros. Em EM_DISPUTA, o árbitro principal decide com `xd <= DA`, o substituto com `DA < xd <= DA + DS`, e σ7 liquida por divisão igual com `xd > DA + DS`. O tempo está em escala abstrata, com constantes pequenas que preservam a ordem dos prazos de P; `V = 11` é ímpar para exercitar o resto da divisão.
- `explorar_discreto.py`: exploração exaustiva do mesmo modelo em tempo discreto, com passo de 1/2. Confere as consultas sem o UPPAAL.

## Como executar no UPPAAL

Em uma máquina com UPPAAL 4.1 ou 5.x:

```
verifyta modelo/mellow_uppaal.xml
```

**Resultado (UPPAAL 5.0.0, 19/12/2026): as 13 consultas são satisfeitas**, com 33 estados simbólicos e no máximo 1 ms de CPU por consulta. Com `TMAX` reduzido em uma unidade, só a consulta de L1 com horizonte falha. Saída completa, com as duas execuções, em [`verifyta_saida.txt`](verifyta_saida.txt).

## Resultado da exploração discreta

`python3 modelo/explorar_discreto.py`:
- 171 215 estados explorados.
- Nenhuma violação de S1, S2, do horizonte T_max = 39, de ausência de bloqueio ou dos valores da divisão igual.
- Os três desfechos de EM_DISPUTA (principal, substituto e divisão igual) são alcançados.
- EM_DISPUTA é alcançável com x0 = T_max, o que mostra que o horizonte é justo.

Teste de sensibilidade: `python3 modelo/explorar_discreto.py -1`, que reduz T_max em uma unidade, acusa 4 violações de horizonte.

O script reimplementa em Python o autômato descrito no XML. Ele confere essa reimplementação, e não o arquivo XML em si.

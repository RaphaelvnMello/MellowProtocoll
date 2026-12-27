/// Custo em R$ do ciclo nominal e do caso conservador em cada rede, com o USDC nativo.
///
/// Junta os resultados já gravados em scripts/out:
///   - gás de execução: comparacaoTokens_chicago.json (Polygon PoS, regras do Chicago) e
///     comparacaoRedes_<rede>.json (Ethereum, Arbitrum One, OP Mainnet e Base);
///   - preço do gás: precoGasRedes.json (mediana de 30 dias, mesmo método nas cinco redes);
///   - taxa de L1 dos rollups: taxaL1_<rede>.json (mediana de 30 dias);
///   - cotações: coingecko_{eth,pol}_2026-10-10.json (fechamento de 10/10/2026) e a PTAX de
///     venda de 09/10/2026 (R$ 4,9892, a mesma da Seção 3.2 do relatório).
///
///   npx hardhat run scripts/custoRedes.ts
///
/// Saída: scripts/out/custoRedes.json
import fs from "fs";
import path from "path";

const OUT = path.join(__dirname, "out");
const PTAX = Number(process.env.P_USD_BRL ?? "4.9892");
const TETO = 3.0;

const ler = (f: string) => JSON.parse(fs.readFileSync(path.join(OUT, f), "utf8"));
const cotacao = (f: string) => ler(f).market_data.current_price.usd as number;

function main() {
  const usd = { eth: cotacao("coingecko_eth_2026-10-10.json"), pol: cotacao("coingecko_pol_2026-10-10.json") };
  const precos = ler("precoGasRedes.json").redes;
  const redes = ["polygon", "ethereum", "arbitrum", "optimism", "base"];
  const resultado: any = { data: new Date().toISOString(), cotacoes: { ...usd, ptax: PTAX }, teto: TETO, redes: {} };

  console.log("| Rede | Preço do gás (Gwei) | Caso | Gás | Execução (nativo) | L1 + operador (nativo) | Custo | % do teto |");
  for (const rede of redes) {
    const g = rede === "polygon" ? ler("comparacaoTokens_chicago.json").tokens.usdc : ler(`comparacaoRedes_${rede}.json`).tokens.usdc;
    const preco = precos[rede];
    if (!preco?.medianaGwei) throw new Error(`sem preço do gás para ${rede}`);
    const l1 = rede === "polygon" || rede === "ethereum" ? null : ler(`taxaL1_${rede}.json`);
    const gwei = Number(preco.medianaGwei);
    const nativoUsd = rede === "polygon" ? usd.pol : usd.eth;
    const casos = {
      nominal: { gas: Number(g.ciclos.nominal.total), l1: l1 ? l1.nominal : null },
      conservador: { gas: Number(g.implantacaoMaisApproveMaisPiorCiclo), l1: l1 ? l1.conservador : null },
    };
    resultado.redes[rede] = { precoGwei: gwei, tempoMedioBlocoSegundos: preco.tempoMedioBlocoSegundos, moedaNativaUsd: nativoUsd, casos: {} };
    for (const [nome, c] of Object.entries(casos)) {
      const execucao = c.gas * gwei * 1e-9;
      const extra = c.l1 ? (Number(c.l1.medianaL1Wei) + Number(c.l1.medianaOperadorWei)) / 1e18 : 0;
      const brl = (execucao + extra) * nativoUsd * PTAX;
      resultado.redes[rede].casos[nome] = { gas: c.gas, execucaoNativo: execucao, l1MaisOperadorNativo: extra, custoBRL: brl, percentualDoTeto: (100 * brl) / TETO, cumpreTeto: brl <= TETO };
      console.log(`| ${rede} | ${gwei} | ${nome} | ${c.gas} | ${execucao.toExponential(4)} | ${extra.toExponential(4)} | R$ ${brl.toFixed(4)} | ${((100 * brl) / TETO).toFixed(2)}% |`);
    }
  }
  fs.writeFileSync(path.join(OUT, "custoRedes.json"), JSON.stringify(resultado, null, 2));
  console.log(`registro em ${path.join(OUT, "custoRedes.json")}`);
}

main();

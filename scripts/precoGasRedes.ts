/// Preço do gás e tempo de bloco de cada rede na janela de 30 dias usada na Polygon PoS
/// (fechamentos diários de 10/09/2026 a 09/10/2026; RELATORIO_EXPERIMENTOS.md, Seção 3.2).
///
/// Para cada dia, toma o último bloco antes de 23:59:59 UTC e, com eth_feeHistory, os 20
/// blocos que terminam nele. O preço de cada bloco é a taxa base mais a gorjeta mediana
/// (percentil 50) das transações do bloco; na Arbitrum, que não repassa gorjeta ao
/// sequenciador, só a taxa base. O valor do dia é a mediana dos 20 blocos, e o da rede, a
/// mediana dos 30 dias. O tempo médio de bloco é a duração da janela dividida pelo número
/// de blocos. Na Polygon, o resultado serve de conferência do valor da Owlracle.
///
///   POLYGON_RPC_URL=... ETHEREUM_RPC_URL=... ARBITRUM_RPC_URL=... OPTIMISM_RPC_URL=... \
///   BASE_RPC_URL=... npx hardhat run scripts/precoGasRedes.ts
///
/// As URLs precisam dar acesso ao histórico da janela. Saída: scripts/out/precoGasRedes.json
import { ethers } from "ethers";
import fs from "fs";
import path from "path";

const REDES = ["polygon", "ethereum", "arbitrum", "optimism", "base"];
const INICIO = Date.UTC(2026, 8, 10); // 10/09/2026
const DIAS = 30;
const BLOCOS_POR_DIA = 20;

function mediana(v: bigint[]): bigint {
  const s = [...v].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2n;
}

/// Repete a chamada até 5 vezes, porque os RPCs públicos falham de forma intermitente.
async function comRepeticao<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i >= 4) throw e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
}

async function bloco(p: ethers.JsonRpcProvider, n: number) {
  const b = await comRepeticao(() => p.getBlock(n));
  if (!b) throw new Error(`bloco ${n} indisponível no RPC`);
  return b;
}

/// Último bloco com timestamp ≤ ts, por busca binária sobre o número do bloco.
async function blocoAte(p: ethers.JsonRpcProvider, ts: number, lo: number, hi: number) {
  while (lo < hi) {
    const m = Math.floor((lo + hi + 1) / 2);
    const b = await bloco(p, m);
    if (b.timestamp <= ts) lo = m; else hi = m - 1;
  }
  return bloco(p, lo);
}

/// Preços efetivos dos BLOCOS_POR_DIA blocos que terminam em n. Na Arbitrum o
/// eth_feeHistory exige o estado do bloco, que os RPCs públicos não guardam para
/// blocos antigos; como lá só entra a taxa base, ela é lida dos próprios blocos.
async function precosAte(p: ethers.JsonRpcProvider, rede: string, n: number): Promise<bigint[]> {
  if (rede === "arbitrum") {
    const precos: bigint[] = [];
    for (let i = n - BLOCOS_POR_DIA + 1; i <= n; i++) precos.push((await bloco(p, i)).baseFeePerGas!);
    return precos;
  }
  const h = await comRepeticao(() => p.send("eth_feeHistory", [ethers.toQuantity(BLOCOS_POR_DIA), ethers.toQuantity(n), [50]]));
  const precos: bigint[] = [];
  for (let i = 0; i < BLOCOS_POR_DIA; i++) precos.push(BigInt(h.baseFeePerGas[i]) + BigInt(h.reward?.[i]?.[0] ?? "0x0"));
  return precos;
}

async function medirRede(rede: string) {
  const url = process.env[`${rede.toUpperCase()}_RPC_URL`];
  if (!url) throw new Error(`defina ${rede.toUpperCase()}_RPC_URL`);
  const p = new ethers.JsonRpcProvider(url, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const ultimo = await comRepeticao(() => p.getBlockNumber());
  const dias: Array<{ data: string; bloco: number; timestamp: number; precoGwei: string }> = [];
  let lo = 1;
  for (let d = 0; d < DIAS; d++) {
    const fim = Math.floor((INICIO + (d + 1) * 86_400_000) / 1000) - 1; // 23:59:59 UTC
    const b = await blocoAte(p, fim, lo, ultimo);
    lo = b.number;
    const precos = await precosAte(p, rede, b.number);
    dias.push({ data: new Date(fim * 1000).toISOString().slice(0, 10), bloco: b.number, timestamp: b.timestamp, precoGwei: ethers.formatUnits(mediana(precos), "gwei") });
    process.stdout.write(".");
  }
  const anterior = await blocoAte(p, Math.floor(INICIO / 1000) - 1, 1, dias[0].bloco);
  const tempoBloco = (dias[DIAS - 1].timestamp - anterior.timestamp) / (dias[DIAS - 1].bloco - anterior.number);
  const med = mediana(dias.map((x) => ethers.parseUnits(x.precoGwei, "gwei")));
  console.log(`\n${rede}: mediana ${ethers.formatUnits(med, "gwei")} Gwei; tempo médio de bloco ${tempoBloco.toFixed(3)} s`);
  return { medianaGwei: ethers.formatUnits(med, "gwei"), tempoMedioBlocoSegundos: Number(tempoBloco.toFixed(3)), primeiroBlocoDaJanela: anterior.number + 1, ultimoBloco: dias[DIAS - 1].bloco, dias };
}

async function main() {
  const lista = process.env.REDES ? process.env.REDES.split(",") : REDES;
  const out = path.join(__dirname, "out", "precoGasRedes.json");
  const resultado: any = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : { redes: {} };
  resultado.janela = "fechamentos diários (23:59:59 UTC) de 2026-09-10 a 2026-10-09";
  resultado.metodo = `mediana diária de ${BLOCOS_POR_DIA} blocos (taxa base + gorjeta mediana; só taxa base na Arbitrum), mediana dos ${DIAS} dias`;
  for (const rede of lista) {
    try {
      resultado.redes[rede] = await medirRede(rede);
    } catch (e: any) {
      console.log(`\n${rede}: ${e.shortMessage ?? e.message}`);
      resultado.redes[rede] = { erro: e.shortMessage ?? e.message };
    }
    resultado.data = new Date().toISOString();
    fs.writeFileSync(out, JSON.stringify(resultado, null, 2));
  }
  console.log(`registro em ${out}`);
}

main().catch((e) => { console.error(e); process.exit(1); });

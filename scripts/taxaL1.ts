/// Taxa de dados cobrada pela L1 (Ethereum) nos rollups, que o fork não reproduz.
///
/// Executa no fork, com o USDC nativo da rede, o ciclo nominal e o caso conservador
/// (implantação + approve + disputa com divisão igual e CIDv1), guarda os bytes de cada
/// transação assinada e consulta o oráculo de taxas da própria rede principal em cada um
/// dos 30 blocos diários da janela de preços (scripts/out/precoGasRedes.json, que precisa
/// existir para a rede):
///   - OP Mainnet e Base: GasPriceOracle (0x420...0F), getL1Fee(bytes) com a transação
///     serializada, e getOperatorFee(gasUsed) quando a rede cobra taxa de operador;
///   - Arbitrum One: NodeInterface (0x...C8), gasEstimateL1Component, multiplicado pela taxa
///     base da L2. É a estimativa que o nó devolve a carteiras e inclui uma margem.
/// O valor de cada caso é a mediana dos 30 dias.
///
///   FORK=1 REDE=optimism OPTIMISM_RPC_URL=... npx hardhat run scripts/taxaL1.ts
///
/// Saída: scripts/out/taxaL1_<rede>.json
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import fs from "fs";
import path from "path";
import { CID_SPEC, USDC_POR_REDE, implantarAcordo, prepararFork, redeFork } from "./lib/fork";

const CHAIN_ID: Record<string, bigint> = { arbitrum: 42161n, optimism: 10n, base: 8453n };

function mediana(v: bigint[]): bigint {
  const s = [...v].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2n;
}

type Tx = { etapa: string; hash: string; to: string | null; data: string; serializada: string; gasUsed: bigint };

async function coletar(etapa: string, hash: string, chainId: bigint): Promise<Tx> {
  const t = (await ethers.provider.getTransaction(hash))!;
  const r = (await ethers.provider.getTransactionReceipt(hash))!;
  // A mesma transação, com o chainId da rede principal no lugar do da rede local.
  const real = ethers.Transaction.from({
    type: t.type, to: t.to, data: t.data, value: t.value, nonce: t.nonce, gasLimit: t.gasLimit,
    maxFeePerGas: t.maxFeePerGas, maxPriorityFeePerGas: t.maxPriorityFeePerGas, gasPrice: t.type === 2 ? null : t.gasPrice,
    chainId, signature: t.signature,
  });
  return { etapa, hash, to: t.to, data: t.data, serializada: real.serialized, gasUsed: r.gasUsed };
}

async function main() {
  const rede = redeFork();
  if (!(rede in CHAIN_ID)) throw new Error("REDE deve ser arbitrum, optimism ou base");
  const precos = JSON.parse(fs.readFileSync(path.join(__dirname, "out", "precoGasRedes.json"), "utf8"));
  const dias: Array<{ data: string; bloco: number }> = precos.redes?.[rede]?.dias;
  if (!dias?.length) throw new Error(`rode antes scripts/precoGasRedes.ts para ${rede}`);
  const fork = await prepararFork();
  const chainId = CHAIN_ID[rede];
  const usdc = USDC_POR_REDE[rede];

  // Ciclo nominal.
  const a = await implantarAcordo("l1:nominal", usdc);
  const nominal: Tx[] = [];
  const passo = async (lista: Tx[], etapa: string, p: Promise<any>) => lista.push(await coletar(etapa, (await (await p).wait()).hash, chainId));
  await passo(nominal, "σ1 aceitar", a.mellow.connect(a.prestador).aceitar());
  await passo(nominal, "σ2 financiar", a.mellow.connect(a.contratante).financiar());
  await passo(nominal, "σ3 iniciarExecucao", a.mellow.connect(a.prestador).iniciarExecucao());
  await passo(nominal, "σ4 confirmarEntrega", a.mellow.connect(a.prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]));
  await passo(nominal, "σ5 aprovarPagamento", a.mellow.connect(a.contratante).aprovarPagamento());

  // Caso conservador: implantação + approve + disputa com divisão igual e CIDv1.
  const g = await implantarAcordo("l1:conservador", usdc);
  const conservador: Tx[] = [await coletar("implantação", g.deployHash, chainId), await coletar("approve", g.approveHash, chainId)];
  await passo(conservador, "σ1 aceitar", g.mellow.connect(g.prestador).aceitar());
  await passo(conservador, "σ2 financiar", g.mellow.connect(g.contratante).financiar());
  await passo(conservador, "σ3 iniciarExecucao", g.mellow.connect(g.prestador).iniciarExecucao());
  await passo(conservador, "σ4 confirmarEntrega (CIDv1)", g.mellow.connect(g.prestador).confirmarEntrega([CID_SPEC]));
  await passo(conservador, "σ6 abrirDisputa (CIDv1)", g.mellow.connect(g.contratante).abrirDisputa([CID_SPEC]));
  await time.increaseTo((await g.mellow.tauDisp()) + (await g.mellow.deltaT5()) + (await g.mellow.deltaT6()) + 1n);
  await passo(conservador, "σ7 acionarWatchdog (divisão igual)", g.mellow.connect(g.contratante).acionarWatchdog());

  const remoto = new ethers.JsonRpcProvider(process.env[`${rede.toUpperCase()}_RPC_URL`]!, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const oraculo = new ethers.Contract("0x420000000000000000000000000000000000000F", [
    "function getL1Fee(bytes) view returns (uint256)",
    "function getOperatorFee(uint256) view returns (uint256)",
  ], remoto);
  const nodeInterface = new ethers.Contract("0x00000000000000000000000000000000000000C8", [
    "function gasEstimateL1Component(address,bool,bytes) payable returns (uint64,uint256,uint256)",
  ], remoto);

  const taxaDe = async (tx: Tx, bloco: number) => {
    const blockTag = ethers.toQuantity(bloco);
    if (rede === "arbitrum") {
      const [gasL1, baseFee] = await nodeInterface.gasEstimateL1Component.staticCall(tx.to ?? ethers.ZeroAddress, tx.to === null, tx.data, { blockTag });
      return { l1: BigInt(gasL1) * BigInt(baseFee), operador: 0n };
    }
    const l1 = BigInt(await oraculo.getL1Fee(tx.serializada, { blockTag }));
    let operador = 0n;
    try { operador = BigInt(await oraculo.getOperatorFee(tx.gasUsed, { blockTag })); } catch { /* rede sem taxa de operador */ }
    return { l1, operador };
  };

  const resumo = async (lista: Tx[]) => {
    const porDia: Array<{ data: string; bloco: number; l1Wei: string; operadorWei: string }> = [];
    for (const d of dias) {
      let l1 = 0n, op = 0n;
      for (const tx of lista) { const t = await taxaDe(tx, d.bloco); l1 += t.l1; op += t.operador; }
      porDia.push({ data: d.data, bloco: d.bloco, l1Wei: l1.toString(), operadorWei: op.toString() });
      process.stdout.write(".");
    }
    const medL1 = mediana(porDia.map((x) => BigInt(x.l1Wei)));
    const medOp = mediana(porDia.map((x) => BigInt(x.operadorWei)));
    return {
      transacoes: lista.map((t) => ({ etapa: t.etapa, bytes: (t.serializada.length - 2) / 2, gasUsed: t.gasUsed.toString() })),
      medianaL1Wei: medL1.toString(), medianaL1Eth: ethers.formatEther(medL1),
      medianaOperadorWei: medOp.toString(), porDia,
    };
  };

  const resultado = {
    data: new Date().toISOString(), rede, fork, token: usdc,
    oraculo: rede === "arbitrum" ? "NodeInterface.gasEstimateL1Component × taxa base da L2" : "GasPriceOracle.getL1Fee + getOperatorFee",
    nominal: await resumo(nominal),
    conservador: await resumo(conservador),
  };
  const out = path.join(__dirname, "out", `taxaL1_${rede}.json`);
  fs.writeFileSync(out, JSON.stringify(resultado, null, 2));
  console.log(`\n${rede}: nominal ${resultado.nominal.medianaL1Eth} ETH; conservador ${resultado.conservador.medianaL1Eth} ETH`);
  console.log(`registro em ${out}`);
}

main().catch((e) => { console.error(e); process.exit(1); });

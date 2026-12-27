/// Ciclo nominal e ciclo com disputa na rede de teste Polygon Amoy (chainId 80002),
/// repetidos e com o token de custódia escolhido.
///
/// Variáveis:
///   AMOY_RPC_URL                  URL de um nó RPC da Amoy
///   AMOY_PK_CONTRATANTE           chave privada do contratante (com ~0,3 POL de teste; repassa o gás aos demais)
///   AMOY_PK_PRESTADOR             chave privada do prestador
///   AMOY_PK_ARBITRO               chave privada do árbitro simulado
///   AMOY_TOKEN                    mock (padrão): um MockERC20 implantado pelo script
///                                 usdc: o USDC de teste da Circle na Amoy; as três carteiras precisam
///                                 somar ao menos AMOY_VALOR, obtido no faucet da Circle
///   AMOY_VALOR                    v em unidades inteiras do token (padrão 1)
///   AMOY_REPETICOES               repetições de cada ciclo (padrão 3)
///
/// Execução na Amoy:
///   set -a; source .env.amoy; set +a; npx hardhat run scripts/cicloAmoy.ts --network amoy
///   set -a; source .env.amoy; set +a; AMOY_TOKEN=usdc npx hardhat run scripts/cicloAmoy.ts --network amoy
/// Referência local, com o mesmo roteiro (só AMOY_TOKEN=mock):
///   npx hardhat run scripts/cicloAmoy.ts
///
/// Antes de cada ciclo, os saldos no token são normalizados como na medição local: o
/// contratante com exatamente v, o prestador com zero e um contrato novo. O gás de uma
/// transferência depende de os saldos envolvidos serem zero ou não, e sem essa
/// normalização as repetições não seriam comparáveis entre si nem com a rede local.
///
/// Saída: scripts/out/cicloAmoy_<token>.json (ou cicloLocal_<token>.json na rede local),
/// com hash, bloco, gasUsed, gás intrínseco (base e calldata) e effectiveGasPrice de cada
/// transação. A diferença gasUsed − gás intrínseco é a execução, que não depende dos
/// bytes dos endereços das carteiras e serve para comparar a Amoy com a rede local.
import { ethers, network } from "hardhat";
import fs from "fs";
import path from "path";
import type { MockERC20 } from "../typechain-types";
import { reprecificarChicago } from "./lib/chicago";

const USDC_TESTE_AMOY = "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582"; // faucet da Circle
const CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"; // CIDv1, 59 caracteres

type Registro = {
  repeticao: number; ciclo: string; etapa: string; hash: string; bloco: number;
  gasUsed: string; gasIntrinseco: string; gasExecucao: string; effectiveGasPrice: string;
  // Só na rede local: gás recalculado com as regras do Chicago (scripts/lib/chicago.ts).
  gasChicago?: string; gasExecucaoChicago?: string;
};

/// Taxas EIP-1559 explícitas. A Amoy só inclui transações com gorjeta de pelo menos
/// 25 Gwei (usa-se a maior entre esse mínimo e a sugerida pelo nó); a estimativa automática do Hardhat limita o teto a pouco acima do base fee,
/// e a gorjeta efetiva fica abaixo do mínimo. O teto usado é 2 × base fee + gorjeta.
/// Na rede local, as taxas ficam a cargo do Hardhat.
const GORJETA_MINIMA = ethers.parseUnits("25", "gwei");
async function taxas(gorjetaMinima = GORJETA_MINIMA): Promise<{ maxFeePerGas?: bigint; maxPriorityFeePerGas?: bigint }> {
  if (network.name === "hardhat") return {};
  const bloco = await ethers.provider.getBlock("latest");
  const base = bloco!.baseFeePerGas ?? 0n;
  const sugerida = BigInt(await ethers.provider.send("eth_maxPriorityFeePerGas", []));
  const gorjeta = sugerida > gorjetaMinima ? sugerida : gorjetaMinima;
  return { maxFeePerGas: 2n * base + gorjeta, maxPriorityFeePerGas: gorjeta };
}

/// Gás intrínseco: 21 000 por transação, 4 por byte nulo e 16 por byte não nulo de
/// calldata; na criação de contrato, mais 32 000 e 2 por palavra de 32 bytes do initcode.
function gasIntrinseco(dados: string, criacao: boolean): bigint {
  const b = ethers.getBytes(dados);
  let g = 21000n;
  for (const x of b) g += x === 0 ? 4n : 16n;
  if (criacao) g += 32000n + 2n * BigInt(Math.ceil(b.length / 32));
  return g;
}

async function main() {
  const local = network.name === "hardhat";
  if (!local && network.name !== "amoy") throw new Error("Use --network amoy, ou a rede local como referência");
  const modo = (process.env.AMOY_TOKEN ?? "mock").toLowerCase();
  if (modo !== "mock" && modo !== "usdc") throw new Error("AMOY_TOKEN deve ser mock ou usdc");
  if (local && modo !== "mock") throw new Error("Na rede local só há o MockERC20");
  const repeticoes = Number(process.env.AMOY_REPETICOES ?? 3);

  const [contratante, prestador, arbitro] = await ethers.getSigners();
  const regs: Registro[] = [];
  const reg = async (repeticao: number, ciclo: string, etapa: string, txp: Promise<any>) => {
    const tx = await txp;
    const r = await tx.wait();
    const intr = gasIntrinseco(tx.data, tx.to === null);
    regs.push({
      repeticao, ciclo, etapa, hash: r.hash, bloco: r.blockNumber, gasUsed: r.gasUsed.toString(),
      gasIntrinseco: intr.toString(), gasExecucao: (r.gasUsed - intr).toString(), effectiveGasPrice: r.gasPrice.toString(),
    });
    if (local) {
      const c = await reprecificarChicago(r.hash);
      regs[regs.length - 1].gasChicago = c.gasChicago.toString();
      regs[regs.length - 1].gasExecucaoChicago = (BigInt(c.gasChicago) - intr).toString();
    }
    console.log(`[${repeticao}] ${ciclo}:${etapa}: gas ${r.gasUsed} @ ${ethers.formatUnits(r.gasPrice, "gwei")} Gwei (${r.hash})`);
  };

  if (!local) {
    // Transações de execuções anteriores que ficaram pendentes (por taxa insuficiente)
    // bloqueiam as seguintes. Cada uma é cancelada por uma transferência de 0 POL para a
    // própria carteira, com o mesmo nonce e gorjeta maior.
    for (const s of [contratante, prestador, arbitro]) {
      const confirmado = await ethers.provider.getTransactionCount(s.address, "latest");
      const pendente = await ethers.provider.getTransactionCount(s.address, "pending");
      for (let nonce = confirmado; nonce < pendente; nonce++) {
        console.log(`cancelando transação pendente de ${s.address} (nonce ${nonce})`);
        await (await s.sendTransaction({ to: s.address, value: 0, nonce, ...(await taxas(ethers.parseUnits("60", "gwei"))) })).wait();
      }
    }
    // Só o contratante precisa receber POL do faucet; ele repassa o gás de prestador e
    // árbitro. Por repetição, o prestador gasta cerca de 550 000 de gás (σ1, σ3 e σ4 nos
    // dois ciclos, mais a devolução do saldo) e o árbitro cerca de 250 000 (σ8 e a reserva);
    // o repasse cobre isso ao preço atual, com margem de 50%.
    const t = await taxas();
    const base = (await ethers.provider.getBlock("latest"))!.baseFeePerGas ?? 0n;
    const preco = base + (t.maxPriorityFeePerGas ?? 0n);
    const necessidade: Array<[typeof prestador, bigint]> = [
      [prestador, (550_000n * BigInt(repeticoes) * preco * 3n) / 2n],
      [arbitro, (250_000n * BigInt(repeticoes) * preco * 3n) / 2n],
    ];
    for (const [s, minimo] of necessidade) {
      const saldo = await ethers.provider.getBalance(s.address);
      if (saldo < minimo) await (await contratante.sendTransaction({ to: s.address, value: minimo - saldo, ...(await taxas()) })).wait();
    }
  }
  console.log(`contratante ${contratante.address}: ${ethers.formatEther(await ethers.provider.getBalance(contratante.address))} POL`);

  const decimals = modo === "usdc"
    ? Number(await (await ethers.getContractAt("MockERC20", USDC_TESTE_AMOY)).decimals())
    : 6;
  const v = ethers.parseUnits(process.env.AMOY_VALOR ?? "1", decimals);

  // O árbitro substituto não assina transações nestes ciclos; basta um endereço distinto dos demais.
  const substituto = ethers.Wallet.createRandom().address;
  console.log(`árbitro substituto ${substituto}`);

  /// Token usado em todos os ciclos. No modo mock, um MockERC20 implantado uma única vez,
  /// com uma reserva cunhada para o árbitro; no modo usdc, o USDC de teste da Circle.
  let token: MockERC20;
  if (modo === "mock") {
    const t = await (await ethers.getContractFactory("MockERC20", contratante)).deploy("Mock USD", "mUSD", decimals, await taxas());
    await t.waitForDeployment();
    await (await t.mint(arbitro.address, 10n * v, await taxas())).wait();
    token = await ethers.getContractAt("MockERC20", await t.getAddress());
  } else {
    token = await ethers.getContractAt("MockERC20", USDC_TESTE_AMOY);
  }

  /// Deixa o contratante com exatamente v e o prestador com zero, movendo o saldo entre
  /// as três carteiras de teste e usando a do árbitro como reserva. O árbitro nunca recebe
  /// do contrato, então o saldo dele não afeta o gás medido. Essas transações não entram
  /// nos registros.
  const normalizarSaldos = async () => {
    const sp = await token.balanceOf(prestador.address);
    if (sp > 0n) await (await token.connect(prestador).transfer(contratante.address, sp, await taxas())).wait();
    const sc = await token.balanceOf(contratante.address);
    if (sc > v) await (await token.connect(contratante).transfer(arbitro.address, sc - v, await taxas())).wait();
    if (sc < v) {
      const sa = await token.balanceOf(arbitro.address);
      if (sc + sa < v) throw new Error(`saldo insuficiente no token: obtenha ao menos ${ethers.formatUnits(v, decimals)} no faucet da Circle`);
      await (await token.connect(arbitro).transfer(contratante.address, v - sc, await taxas())).wait();
    }
  };

  // O registro é gravado ao fim de cada ciclo, para que uma interrupção não perca os anteriores.
  const out = path.join(__dirname, "out", `${local ? "cicloLocal" : "cicloAmoy"}_${modo}.json`);
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const gravar = async () => {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify({
      rede: network.name, chainId, data: new Date().toISOString(),
      token: await token.getAddress(),
      v: v.toString(), repeticoes, contratante: contratante.address, prestador: prestador.address,
      arbitro: arbitro.address, substituto, regs,
    }, null, 2));
  };

  const Mellow = await ethers.getContractFactory("MellowProtocol", contratante);
  for (let rep = 1; rep <= repeticoes; rep++) {
    for (const ciclo of ["nominal", "disputa"] as const) {
      await normalizarSaldos();
      const agora = (await ethers.provider.getBlock("latest"))!.timestamp;
      const m = await Mellow.deploy(
        contratante.address, prestador.address, v,
        agora + 3600, agora + 7200, agora + 86400, 3600,
        CID, await token.getAddress(), arbitro.address, substituto, 3600, 3600, await taxas()
      );
      await reg(rep, ciclo, "deploy", Promise.resolve(m.deploymentTransaction()!));
      const addr = await m.getAddress();
      await reg(rep, ciclo, "approve", token.connect(contratante).approve(addr, v, await taxas()));
      await reg(rep, ciclo, "σ1 aceitar", m.connect(prestador).aceitar(await taxas()));
      await reg(rep, ciclo, "σ2 financiar", m.connect(contratante).financiar(await taxas()));
      await reg(rep, ciclo, "σ3 iniciarExecucao", m.connect(prestador).iniciarExecucao(await taxas()));
      await reg(rep, ciclo, "σ4 confirmarEntrega", m.connect(prestador).confirmarEntrega([CID], await taxas()));
      if (ciclo === "nominal") {
        await reg(rep, ciclo, "σ5 aprovarPagamento", m.connect(contratante).aprovarPagamento(await taxas()));
      } else {
        await reg(rep, ciclo, "σ6 abrirDisputa", m.connect(contratante).abrirDisputa([CID], await taxas()));
        await reg(rep, ciclo, "σ8 executarDecisao", m.connect(arbitro).executarDecisao(v * 3n / 10n, await taxas()));
      }
      const saldo = await token.balanceOf(addr);
      console.log(`[${rep}] ${ciclo}: estado ${await m.estado()}, saldo final ${saldo}`);
      if (saldo !== 0n) throw new Error("saldo residual: S1 violada");
      await gravar();
    }
  }

  console.log(`registros em ${out}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });

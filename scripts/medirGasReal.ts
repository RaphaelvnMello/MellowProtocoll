/// Gás de cada função e de cada ciclo do MellowProtocol, medido por recibo.
///
/// Medição de referência (rede local, MockERC20):
///   npx hardhat run scripts/medirGasReal.ts
///
/// Comparação de tokens de custódia (mesmos ciclos, código real de cada token no fork
/// da Polygon PoS; ver hardhat.config.ts):
///   FORK=1 POLYGON_RPC_URL=... TOKEN=todos npx hardhat run scripts/medirGasReal.ts
/// TOKEN aceita mock, usdc, brz, brl1, um endereço 0x... ou uma lista separada por
/// vírgulas; "todos" equivale a mock,usdc,brz,brl1. Saída: scripts/out/comparacaoTokens.json
///
/// Comparação entre redes (mesmos ciclos com o USDC nativo de cada rede):
///   FORK=1 REDE=ethereum ETHEREUM_RPC_URL=... TOKEN=todos npx hardhat run scripts/medirGasReal.ts
/// REDE aceita polygon, ethereum, arbitrum, optimism e base; fora da Polygon, "todos"
/// equivale a mock,usdc. Saída: scripts/out/comparacaoRedes_<rede>.json
///
/// Regras de gás da Polygon PoS: a Polygon cobra o primeiro acesso a cada posição de
/// armazenamento com os valores do hardfork Chicago (PIP-88), e o Hardhat usa os do
/// Ethereum. Com REGRAS=chicago, cada medição é recalculada com as regras da Polygon
/// (scripts/lib/chicago.ts); sem a variável, o script devolve o gás do Hardhat. Na
/// comparação de tokens, a saída passa a ser scripts/out/comparacaoTokens_chicago.json.
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import fs from "fs";
import path from "path";
import { CID_SPEC, emFork, implantarAcordo, motivo, prepararFork, redeFork, tokensDaRede } from "./lib/fork";
import { gasDoRecibo } from "./lib/chicago";

async function deploy(cidSpec: string) {
  const [contratante, prestador, arbitragem, , arbitragemSubstituta] = await ethers.getSigners();
  const decimals = 6;
  const valorServico = ethers.parseUnits("1000", decimals);

  const MockERC20 = await ethers.getContractFactory("MockERC20");
  const token = await MockERC20.deploy("Mock USD", "mUSD", decimals);
  await token.waitForDeployment();
  await token.mint(contratante.address, valorServico);

  const agora = await time.latest();
  const tauAceite = agora + 3 * 24 * 60 * 60;
  const tauFinanc = agora + 6 * 24 * 60 * 60;
  const tauExec = agora + 20 * 24 * 60 * 60;
  const deltaTInsp = 5 * 24 * 60 * 60;
  const deltaT5 = 7 * 24 * 60 * 60;
  const deltaT6 = 4 * 24 * 60 * 60;

  const MellowProtocol = await ethers.getContractFactory("MellowProtocol");
  const deployTx = await MellowProtocol.deploy(
    contratante.address,
    prestador.address,
    valorServico,
    tauAceite,
    tauFinanc,
    tauExec,
    deltaTInsp,
    cidSpec,
    await token.getAddress(),
    arbitragem.address,
    arbitragemSubstituta.address,
    deltaT5,
    deltaT6
  );
  await deployTx.waitForDeployment();
  const deployReceipt = await deployTx.deploymentTransaction()!.wait();

  await token.connect(contratante).approve(await deployTx.getAddress(), valorServico);

  return {
    mellow: deployTx, token, contratante, prestador, arbitragem, arbitragemSubstituta, valorServico,
    deployGas: await gasDoRecibo(deployReceipt!),
  };
}

async function gasDe(txPromise: Promise<any>): Promise<bigint> {
  const tx = await txPromise;
  const receipt = await tx.wait();
  return gasDoRecibo(receipt);
}

async function main() {
  if (process.env.TOKEN) {
    await compararTokens(process.env.TOKEN);
    return;
  }
  const cidSpecReal = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"; // mesma usada em test/fixtures.ts

  console.log("=== Deploy (mesma cidSpec de fixtures.ts) ===");
  const d0 = await deploy(cidSpecReal);
  console.log("Deploy gasUsed (receipt real):", d0.deployGas.toString());

  console.log("\n=== Ciclo nominal sigma1->sigma5 (receipts individuais) ===");
  {
    const { mellow, contratante, prestador } = await deploy(cidSpecReal);
    const g1 = await gasDe(mellow.connect(prestador).aceitar());
    const g2 = await gasDe(mellow.connect(contratante).financiar());
    const g3 = await gasDe(mellow.connect(prestador).iniciarExecucao());
    const g4 = await gasDe(mellow.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]));
    const g5 = await gasDe(mellow.connect(contratante).aprovarPagamento());
    const total = g1 + g2 + g3 + g4 + g5;
    console.log({ aceitar: g1.toString(), financiar: g2.toString(), iniciarExecucao: g3.toString(), confirmarEntrega: g4.toString(), aprovarPagamento: g5.toString() });
    console.log("TOTAL ciclo nominal:", total.toString());
  }

  console.log("\n=== Ciclo com disputa — executarDecisao(0) (1 transfer, so contratante) ===");
  {
    const { mellow, contratante, prestador, arbitragem } = await deploy(cidSpecReal);
    const g1 = await gasDe(mellow.connect(prestador).aceitar());
    const g2 = await gasDe(mellow.connect(contratante).financiar());
    const g3 = await gasDe(mellow.connect(prestador).iniciarExecucao());
    const g4 = await gasDe(mellow.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]));
    const g6 = await gasDe(mellow.connect(contratante).abrirDisputa(["cid-disputa"]));
    const g8 = await gasDe(mellow.connect(arbitragem).executarDecisao(0n));
    const total = g1 + g2 + g3 + g4 + g6 + g8;
    console.log({ executarDecisao_valor0: g8.toString() });
    console.log("TOTAL ciclo disputa (valor=0):", total.toString());
  }

  console.log("\n=== Ciclo com disputa — executarDecisao(v) (1 transfer, tudo p/ prestador) ===");
  {
    const { mellow, contratante, prestador, arbitragem, valorServico } = await deploy(cidSpecReal);
    const g1 = await gasDe(mellow.connect(prestador).aceitar());
    const g2 = await gasDe(mellow.connect(contratante).financiar());
    const g3 = await gasDe(mellow.connect(prestador).iniciarExecucao());
    const g4 = await gasDe(mellow.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]));
    const g6 = await gasDe(mellow.connect(contratante).abrirDisputa(["cid-disputa"]));
    const g8 = await gasDe(mellow.connect(arbitragem).executarDecisao(valorServico));
    const total = g1 + g2 + g3 + g4 + g6 + g8;
    console.log({ executarDecisao_valorTotal: g8.toString() });
    console.log("TOTAL ciclo disputa (valor=v):", total.toString());
  }

  console.log("\n=== Ciclo com disputa — executarDecisao(v/4) (2 transfers, parcial — PIOR CASO esperado) ===");
  {
    const { mellow, contratante, prestador, arbitragem, valorServico } = await deploy(cidSpecReal);
    const g1 = await gasDe(mellow.connect(prestador).aceitar());
    const g2 = await gasDe(mellow.connect(contratante).financiar());
    const g3 = await gasDe(mellow.connect(prestador).iniciarExecucao());
    const g4 = await gasDe(mellow.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]));
    const g6 = await gasDe(mellow.connect(contratante).abrirDisputa(["cid-disputa"]));
    const g8 = await gasDe(mellow.connect(arbitragem).executarDecisao(valorServico / 4n));
    const total = g1 + g2 + g3 + g4 + g6 + g8;
    console.log({ abrirDisputa: g6.toString(), executarDecisao_parcial: g8.toString() });
    console.log("TOTAL ciclo disputa (parcial):", total.toString());
  }

  console.log("\n=== Ciclo via watchdog Delta t4 (sigma1-4, acionarWatchdog libera fundos) ===");
  {
    const { mellow, token, contratante, prestador } = await deploy(cidSpecReal);
    const g1 = await gasDe(mellow.connect(prestador).aceitar());
    const g2 = await gasDe(mellow.connect(contratante).financiar());
    const g3 = await gasDe(mellow.connect(prestador).iniciarExecucao());
    const g4 = await gasDe(mellow.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]));
    const deltaTInsp = Number(await mellow.deltaTInsp());
    const tauEnt = await mellow.tauEnt();
    await time.increaseTo(tauEnt + BigInt(deltaTInsp) + 1n);
    const g7 = await gasDe(mellow.connect(contratante).acionarWatchdog());
    const total = g1 + g2 + g3 + g4 + g7;
    console.log({ acionarWatchdog_delta4: g7.toString() });
    console.log("TOTAL ciclo watchdog Δt4:", total.toString());
  }

  console.log("\n=== Ciclo com disputa — decisão do árbitro substituto, executarDecisao(v/4) (2 transfers) ===");
  {
    const { mellow, contratante, prestador, arbitragemSubstituta, valorServico } = await deploy(cidSpecReal);
    const g1 = await gasDe(mellow.connect(prestador).aceitar());
    const g2 = await gasDe(mellow.connect(contratante).financiar());
    const g3 = await gasDe(mellow.connect(prestador).iniciarExecucao());
    const g4 = await gasDe(mellow.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]));
    const g6 = await gasDe(mellow.connect(contratante).abrirDisputa(["cid-disputa"]));
    await time.increaseTo((await mellow.tauDisp()) + (await mellow.deltaT5()) + 1n);
    const g8 = await gasDe(mellow.connect(arbitragemSubstituta).executarDecisao(valorServico / 4n));
    const total = g1 + g2 + g3 + g4 + g6 + g8;
    console.log({ executarDecisao_substituto_parcial: g8.toString() });
    console.log("TOTAL ciclo disputa (substituto, parcial):", total.toString());
  }

  console.log("\n=== Ciclo com disputa — divisão igual por acionarWatchdog em EM_DISPUTA (2 transfers) ===");
  {
    const { mellow, contratante, prestador } = await deploy(cidSpecReal);
    const g1 = await gasDe(mellow.connect(prestador).aceitar());
    const g2 = await gasDe(mellow.connect(contratante).financiar());
    const g3 = await gasDe(mellow.connect(prestador).iniciarExecucao());
    const g4 = await gasDe(mellow.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]));
    const g6 = await gasDe(mellow.connect(contratante).abrirDisputa(["cid-disputa"]));
    await time.increaseTo((await mellow.tauDisp()) + (await mellow.deltaT5()) + (await mellow.deltaT6()) + 1n);
    const g7 = await gasDe(mellow.connect(contratante).acionarWatchdog());
    const total = g1 + g2 + g3 + g4 + g6 + g7;
    console.log({ acionarWatchdog_divisaoIgual: g7.toString() });
    console.log("TOTAL ciclo disputa (divisão igual):", total.toString());
  }

  console.log("\n=== Ciclo de inexecução (sigma1-3, watchdog Delta t3, executarDecisao(0) pelo principal) ===");
  {
    const { mellow, contratante, prestador, arbitragem } = await deploy(cidSpecReal);
    const g1 = await gasDe(mellow.connect(prestador).aceitar());
    const g2 = await gasDe(mellow.connect(contratante).financiar());
    const g3 = await gasDe(mellow.connect(prestador).iniciarExecucao());
    await time.increaseTo((await mellow.tauExec()) + 1n);
    const g7 = await gasDe(mellow.connect(contratante).acionarWatchdog());
    const g8 = await gasDe(mellow.connect(arbitragem).executarDecisao(0n));
    const total = g1 + g2 + g3 + g7 + g8;
    console.log({ acionarWatchdog_delta3: g7.toString(), executarDecisao_valor0: g8.toString() });
    console.log("TOTAL ciclo inexecução (decisão do principal):", total.toString());
  }

  console.log("\n=== Ciclo de inexecução sem decisão (sigma1-3, watchdog Delta t3, divisão igual) ===");
  {
    const { mellow, contratante, prestador } = await deploy(cidSpecReal);
    const g1 = await gasDe(mellow.connect(prestador).aceitar());
    const g2 = await gasDe(mellow.connect(contratante).financiar());
    const g3 = await gasDe(mellow.connect(prestador).iniciarExecucao());
    await time.increaseTo((await mellow.tauExec()) + 1n);
    const g7a = await gasDe(mellow.connect(contratante).acionarWatchdog());
    await time.increaseTo((await mellow.tauDisp()) + (await mellow.deltaT5()) + (await mellow.deltaT6()) + 1n);
    const g7b = await gasDe(mellow.connect(contratante).acionarWatchdog());
    const total = g1 + g2 + g3 + g7a + g7b;
    console.log({ acionarWatchdog_delta3: g7a.toString(), acionarWatchdog_divisaoIgual: g7b.toString() });
    console.log("TOTAL ciclo inexecução (divisão igual):", total.toString());
  }

  console.log("\n=== Evidências no formato CIDv1 (59 caracteres) em σ4 e σ6 ===");
  {
    const cidV1 = cidSpecReal;
    const a = await deploy(cidSpecReal);
    const g1 = await gasDe(a.mellow.connect(a.prestador).aceitar());
    const g2 = await gasDe(a.mellow.connect(a.contratante).financiar());
    const g3 = await gasDe(a.mellow.connect(a.prestador).iniciarExecucao());
    const g4 = await gasDe(a.mellow.connect(a.prestador).confirmarEntrega([cidV1]));
    const g5 = await gasDe(a.mellow.connect(a.contratante).aprovarPagamento());
    console.log({ confirmarEntrega_CIDv1: g4.toString() });
    console.log("TOTAL ciclo nominal (CIDv1):", (g1 + g2 + g3 + g4 + g5).toString());

    const b = await deploy(cidSpecReal);
    const h1 = await gasDe(b.mellow.connect(b.prestador).aceitar());
    const h2 = await gasDe(b.mellow.connect(b.contratante).financiar());
    const h3 = await gasDe(b.mellow.connect(b.prestador).iniciarExecucao());
    const h4 = await gasDe(b.mellow.connect(b.prestador).confirmarEntrega([cidV1]));
    const h6 = await gasDe(b.mellow.connect(b.contratante).abrirDisputa([cidV1]));
    const h8 = await gasDe(b.mellow.connect(b.arbitragem).executarDecisao(b.valorServico / 4n));
    console.log({ abrirDisputa_CIDv1: h6.toString() });
    console.log("TOTAL ciclo disputa parcial (CIDv1):", (h1 + h2 + h3 + h4 + h6 + h8).toString());

    const k = await deploy(cidSpecReal);
    const k1 = await gasDe(k.mellow.connect(k.prestador).aceitar());
    const k2 = await gasDe(k.mellow.connect(k.contratante).financiar());
    const k3 = await gasDe(k.mellow.connect(k.prestador).iniciarExecucao());
    const k4 = await gasDe(k.mellow.connect(k.prestador).confirmarEntrega([cidV1]));
    const k6 = await gasDe(k.mellow.connect(k.contratante).abrirDisputa([cidV1]));
    await time.increaseTo((await k.mellow.tauDisp()) + (await k.mellow.deltaT5()) + (await k.mellow.deltaT6()) + 1n);
    const k7 = await gasDe(k.mellow.connect(k.contratante).acionarWatchdog());
    console.log("TOTAL ciclo disputa com divisão igual (CIDv1):", (k1 + k2 + k3 + k4 + k6 + k7).toString());
  }

  console.log("\n=== approve do token pelo contratante (fora de Σ, prévio a σ2) ===");
  {
    const [contratante] = await ethers.getSigners();
    const token = await (await ethers.getContractFactory("MockERC20")).deploy("Mock USD", "mUSD", 6);
    await token.mint(contratante.address, ethers.parseUnits("1000", 6));
    const destino = ethers.Wallet.createRandom().address;
    const gAp = await gasDe(token.connect(contratante).approve(destino, ethers.parseUnits("1000", 6)));
    console.log("approve (allowance de zero para v):", gAp.toString());
  }

  console.log("\n=== Variante experimental clonável (MellowProtocolClonable via fábrica) ===");
  {
    const [contratante, prestador, arbitragem, , arbitragemSubstituta] = await ethers.getSigners();
    const valorServico = ethers.parseUnits("1000", 6);
    const fabrica = await (await ethers.getContractFactory("MellowProtocolCloneFactory")).deploy();

    // Token novo por clone, como em deploy(): os destinatários partem de saldo zero,
    // o que torna os custos de liquidação comparáveis aos do contrato principal.
    async function novoClone() {
      const token = await (await ethers.getContractFactory("MockERC20")).deploy("Mock USD", "mUSD", 6);
      await token.mint(contratante.address, valorServico);
      const agora = await time.latest();
      const tx = await fabrica.criarInstancia(
        contratante.address, prestador.address, valorServico,
        agora + 3 * 24 * 60 * 60, agora + 6 * 24 * 60 * 60, agora + 20 * 24 * 60 * 60, 5 * 24 * 60 * 60,
        cidSpecReal, await token.getAddress(), arbitragem.address, arbitragemSubstituta.address,
        7 * 24 * 60 * 60, 4 * 24 * 60 * 60
      );
      const recibo = await tx.wait();
      const ev = recibo!.logs
        .map((l: any) => { try { return fabrica.interface.parseLog(l); } catch { return null; } })
        .find((e: any) => e?.name === "InstanciaCriada");
      const clone = await ethers.getContractAt("MellowProtocolClonable", ev!.args[0] as string);
      await token.connect(contratante).approve(await clone.getAddress(), valorServico);
      return { clone, criacao: await gasDoRecibo(recibo!) };
    }

    const naive = await gasDoRecibo((await (await fabrica.criarInstanciaNaiveSemArgumentos()).wait())!);
    console.log("Clones.clone (naive, NAO funcional):", naive.toString());

    const a = await novoClone();
    console.log("Clones.cloneWithImmutableArgs (funcional):", a.criacao.toString());
    const g1 = await gasDe(a.clone.connect(prestador).aceitar());
    const g2 = await gasDe(a.clone.connect(contratante).financiar());
    const g3 = await gasDe(a.clone.connect(prestador).iniciarExecucao());
    const g4 = await gasDe(a.clone.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]));
    const g5 = await gasDe(a.clone.connect(contratante).aprovarPagamento());
    console.log({ aceitar: g1.toString(), financiar: g2.toString(), iniciarExecucao: g3.toString(), confirmarEntrega: g4.toString(), aprovarPagamento: g5.toString() });
    console.log("TOTAL ciclo nominal sobre o clone:", (g1 + g2 + g3 + g4 + g5).toString());

    const b = await novoClone();
    await b.clone.connect(prestador).aceitar();
    await b.clone.connect(contratante).financiar();
    await b.clone.connect(prestador).iniciarExecucao();
    await b.clone.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]);
    const g6 = await gasDe(b.clone.connect(contratante).abrirDisputa(["cid-disputa"]));
    const g8 = await gasDe(b.clone.connect(arbitragem).executarDecisao(valorServico / 4n));
    console.log({ abrirDisputa: g6.toString(), executarDecisao_parcial: g8.toString() });
    console.log("TOTAL ciclo disputa (parcial) sobre o clone:", (g1 + g2 + g3 + g4 + g6 + g8).toString());

    const DT5 = 7n * 24n * 60n * 60n;
    const DT6 = 4n * 24n * 60n * 60n;

    const c = await novoClone();
    await c.clone.connect(prestador).aceitar();
    await c.clone.connect(contratante).financiar();
    await c.clone.connect(prestador).iniciarExecucao();
    await c.clone.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]);
    await c.clone.connect(contratante).abrirDisputa(["cid-disputa"]);
    await time.increaseTo((await c.clone.tauDisp()) + DT5 + 1n);
    const g8s = await gasDe(c.clone.connect(arbitragemSubstituta).executarDecisao(valorServico / 4n));
    console.log({ executarDecisao_substituto_parcial: g8s.toString() });
    console.log("TOTAL ciclo disputa (substituto, parcial) sobre o clone:", (g1 + g2 + g3 + g4 + g6 + g8s).toString());

    const d = await novoClone();
    await d.clone.connect(prestador).aceitar();
    await d.clone.connect(contratante).financiar();
    await d.clone.connect(prestador).iniciarExecucao();
    await d.clone.connect(prestador).confirmarEntrega(["bafybeih_entrega_cid_1"]);
    await d.clone.connect(contratante).abrirDisputa(["cid-disputa"]);
    await time.increaseTo((await d.clone.tauDisp()) + DT5 + DT6 + 1n);
    const g7d = await gasDe(d.clone.connect(contratante).acionarWatchdog());
    console.log({ acionarWatchdog_divisaoIgual: g7d.toString() });
    console.log("TOTAL ciclo disputa (divisão igual) sobre o clone:", (g1 + g2 + g3 + g4 + g6 + g7d).toString());

    const e = await novoClone();
    const e1 = await gasDe(e.clone.connect(prestador).aceitar());
    const e2 = await gasDe(e.clone.connect(contratante).financiar());
    const e3 = await gasDe(e.clone.connect(prestador).iniciarExecucao());
    await time.increaseTo((await e.clone.parametros()).tauExec + 1n);
    const e7 = await gasDe(e.clone.connect(contratante).acionarWatchdog());
    const e8 = await gasDe(e.clone.connect(arbitragem).executarDecisao(0n));
    console.log({ acionarWatchdog_delta3: e7.toString(), executarDecisao_valor0: e8.toString() });
    console.log("TOTAL ciclo inexecução (decisão do principal) sobre o clone:", (e1 + e2 + e3 + e7 + e8).toString());
  }
}

// ---------------------------------------------------------------------------------
// Comparação de tokens de custódia
// ---------------------------------------------------------------------------------
//
// Cada ciclo usa um acordo novo, com carteiras novas (saldo zero no token) e com o
// contratante recebendo exatamente v antes do approve, como na medição de referência.
// Para os tokens reais, o saldo inicial é gravado no armazenamento do token; o gás das
// transações medidas não depende de como esse saldo foi criado.

const CID_ENTREGA = "bafybeih_entrega_cid_1";
const CID_DISPUTA = "cid-disputa";

type Passo = { etapa: string; gas: string };
type Ciclo = { passos: Passo[]; total: string };

async function medirCiclos(rotulo: string, enderecoToken: string | null) {
  let n = 0;
  const ciclos: Record<string, Ciclo> = {};
  const registrar = (nome: string, passos: Array<[string, bigint]>) => {
    ciclos[nome] = {
      passos: passos.map(([etapa, g]) => ({ etapa, gas: g.toString() })),
      total: passos.reduce((s, [, g]) => s + g, 0n).toString(),
    };
  };

  const ate = async (a: Awaited<ReturnType<typeof implantarAcordo>>, estado: "EM_EXECUCAO" | "ENTREGUE") => {
    const p: Array<[string, bigint]> = [
      ["σ1 aceitar", await gasDe(a.mellow.connect(a.prestador).aceitar())],
      ["σ2 financiar", await gasDe(a.mellow.connect(a.contratante).financiar())],
      ["σ3 iniciarExecucao", await gasDe(a.mellow.connect(a.prestador).iniciarExecucao())],
    ];
    if (estado === "ENTREGUE") p.push(["σ4 confirmarEntrega", await gasDe(a.mellow.connect(a.prestador).confirmarEntrega([CID_ENTREGA]))]);
    return p;
  };

  // Nominal: σ1–σ5. Registra também a implantação e o approve deste acordo.
  const a = await implantarAcordo(`${rotulo}:${n++}`, enderecoToken);
  const nominal = await ate(a, "ENTREGUE");
  nominal.push(["σ5 aprovarPagamento", await gasDe(a.mellow.connect(a.contratante).aprovarPagamento())]);
  registrar("nominal", nominal);
  const saldoFinal = await a.token.balanceOf(await a.mellow.getAddress());
  if (saldoFinal !== 0n) throw new Error(`${rotulo}: saldo residual no ciclo nominal`);

  // Liberação automática por Δt4.
  const b = await implantarAcordo(`${rotulo}:${n++}`, enderecoToken);
  const delta4 = await ate(b, "ENTREGUE");
  await time.increaseTo((await b.mellow.tauEnt()) + (await b.mellow.deltaTInsp()) + 1n);
  delta4.push(["σ7 acionarWatchdog (Δt4)", await gasDe(b.mellow.connect(b.contratante).acionarWatchdog())]);
  registrar("delta4", delta4);

  // Disputa com decisão parcial do árbitro principal (duas transferências).
  const c = await implantarAcordo(`${rotulo}:${n++}`, enderecoToken);
  const disputa = await ate(c, "ENTREGUE");
  disputa.push(["σ6 abrirDisputa", await gasDe(c.mellow.connect(c.contratante).abrirDisputa([CID_DISPUTA]))]);
  disputa.push(["σ8 executarDecisao(v/4)", await gasDe(c.mellow.connect(c.arbitragem).executarDecisao(c.v / 4n))]);
  registrar("disputaParcial", disputa);

  // Disputa sem decisão, encerrada pela divisão igual.
  const d = await implantarAcordo(`${rotulo}:${n++}`, enderecoToken);
  const divisao = await ate(d, "ENTREGUE");
  divisao.push(["σ6 abrirDisputa", await gasDe(d.mellow.connect(d.contratante).abrirDisputa([CID_DISPUTA]))]);
  await time.increaseTo((await d.mellow.tauDisp()) + (await d.mellow.deltaT5()) + (await d.mellow.deltaT6()) + 1n);
  divisao.push(["σ7 acionarWatchdog (divisão igual)", await gasDe(d.mellow.connect(d.contratante).acionarWatchdog())]);
  registrar("disputaDivisaoIgual", divisao);

  // Inexecução: Δt3 e devolução integral pelo árbitro principal (uma transferência).
  const e = await implantarAcordo(`${rotulo}:${n++}`, enderecoToken);
  const inexecucao = await ate(e, "EM_EXECUCAO");
  await time.increaseTo((await e.mellow.tauExec()) + 1n);
  inexecucao.push(["σ7 acionarWatchdog (Δt3)", await gasDe(e.mellow.connect(e.contratante).acionarWatchdog())]);
  inexecucao.push(["σ8 executarDecisao(0)", await gasDe(e.mellow.connect(e.arbitragem).executarDecisao(0n))]);
  registrar("inexecucao", inexecucao);

  // Inexecução sem decisão, encerrada pela divisão igual.
  const f = await implantarAcordo(`${rotulo}:${n++}`, enderecoToken);
  const inexDivisao = await ate(f, "EM_EXECUCAO");
  await time.increaseTo((await f.mellow.tauExec()) + 1n);
  inexDivisao.push(["σ7 acionarWatchdog (Δt3)", await gasDe(f.mellow.connect(f.contratante).acionarWatchdog())]);
  await time.increaseTo((await f.mellow.tauDisp()) + (await f.mellow.deltaT5()) + (await f.mellow.deltaT6()) + 1n);
  inexDivisao.push(["σ7 acionarWatchdog (divisão igual)", await gasDe(f.mellow.connect(f.contratante).acionarWatchdog())]);
  registrar("inexecucaoDivisaoIgual", inexDivisao);

  // Pior ciclo da medição de referência: divisão igual com evidências CIDv1 em σ4 e σ6.
  const g = await implantarAcordo(`${rotulo}:${n++}`, enderecoToken);
  const pior = await ate(g, "EM_EXECUCAO");
  pior.push(["σ4 confirmarEntrega (CIDv1)", await gasDe(g.mellow.connect(g.prestador).confirmarEntrega([CID_SPEC]))]);
  pior.push(["σ6 abrirDisputa (CIDv1)", await gasDe(g.mellow.connect(g.contratante).abrirDisputa([CID_SPEC]))]);
  await time.increaseTo((await g.mellow.tauDisp()) + (await g.mellow.deltaT5()) + (await g.mellow.deltaT6()) + 1n);
  pior.push(["σ7 acionarWatchdog (divisão igual)", await gasDe(g.mellow.connect(g.contratante).acionarWatchdog())]);
  registrar("disputaDivisaoIgualCIDv1", pior);

  const maior = Object.entries(ciclos).reduce((m, [k, c]) => (BigInt(c.total) > BigInt(m[1].total) ? [k, c] : m));
  return {
    endereco: enderecoToken ?? "MockERC20 (implantado a cada acordo)",
    simbolo: await a.token.symbol(),
    decimais: Number(await a.token.decimals()),
    implantacao: a.deployGas.toString(),
    approve: a.approveGas.toString(),
    ciclos,
    piorCiclo: maior[0],
    implantacaoMaisApproveMaisPiorCiclo: (a.deployGas + a.approveGas + BigInt(maior[1].total)).toString(),
  };
}

async function compararTokens(param: string) {
  const tokens = tokensDaRede();
  const lista = param === "todos" ? ["mock", ...Object.keys(tokens)] : param.split(",").map((t) => t.trim());
  const precisaFork = lista.some((t) => t !== "mock");
  if (precisaFork && !emFork()) throw new Error("Tokens reais exigem FORK=1 e a URL de RPC da rede (ver hardhat.config.ts)");
  const fork = emFork() ? await prepararFork() : null;
  const resultado: any = { data: new Date().toISOString(), fork, tokens: {} as Record<string, any> };

  for (const t of lista) {
    const endereco = t === "mock" ? null : (tokens[t] ?? (ethers.isAddress(t) ? t : null));
    if (t !== "mock" && endereco === null) throw new Error(`token desconhecido: ${t}`);
    console.log(`\n=== ${t} ===`);
    try {
      resultado.tokens[t] = await medirCiclos(t, endereco);
    } catch (e: any) {
      const iface = (await ethers.getContractFactory("MellowProtocol")).interface;
      resultado.tokens[t] = { endereco, erro: motivo(e, iface) };
    }
    console.log(JSON.stringify(resultado.tokens[t], null, 2));
  }

  // Resumo: acréscimo de cada token sobre o MockERC20, por ciclo.
  const base = resultado.tokens.mock;
  if (base?.ciclos) {
    console.log("\n=== Resumo (gás total por ciclo; acréscimo sobre o MockERC20) ===");
    for (const [t, r] of Object.entries<any>(resultado.tokens)) {
      if (!r.ciclos) { console.log(`${t}: ${r.erro}`); continue; }
      const linhas = Object.entries<any>(r.ciclos).map(([nome, c]) => {
        const dif = BigInt(c.total) - BigInt(base.ciclos[nome].total);
        return `${nome} ${c.total} (${dif >= 0n ? "+" : ""}${dif})`;
      });
      console.log(`${t}: approve ${r.approve}; ${linhas.join("; ")}`);
    }
  }

  const regras = (process.env.REGRAS ?? "").toLowerCase() === "chicago" ? "chicago" : "hardhat";
  resultado.regrasDeGas = regras;
  const rede = emFork() ? redeFork() : "polygon";
  if (rede !== "polygon" && regras === "chicago") throw new Error("REGRAS=chicago só se aplica à Polygon PoS");
  const nome = rede !== "polygon" ? `comparacaoRedes_${rede}.json`
    : regras === "chicago" ? "comparacaoTokens_chicago.json" : "comparacaoTokens.json";
  const out = path.join(__dirname, "out", nome);
  fs.writeFileSync(out, JSON.stringify(resultado, null, 2));
  console.log(`\nregistro em ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

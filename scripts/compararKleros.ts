/// Comparação de gás com a custódia arbitrável do Kleros (MultipleArbitrableTokenTransaction,
/// contracts/comparadores/kleros), no mesmo ambiente da comparação de tokens: fork da Polygon
/// PoS no bloco 99 300 000, USDC nativo, v = 1000 USDC, carteiras novas por cenário e, com
/// REGRAS=chicago, o gás recalculado com as regras da Polygon. A disputa é decidida pelo
/// CentralizedArbitrator do mesmo repositório, no lugar da Kleros real.
///
///   FORK=1 POLYGON_RPC_URL=... REGRAS=chicago npx hardhat run scripts/compararKleros.ts
///
/// Equivalência dos cenários (MellowProtocol → Kleros):
///   implantação          → implantação da custódia (uma vez, serve a várias transações)
///   depósito (approve+σ2) → approve + createTransaction
///   liberação normal      → pay (o pagador libera o valor)
///   liberação por prazo   → executeTransaction depois de timeoutPayment sem disputa
///   inexecução            → o pagador abre disputa e o recebedor não paga a taxa: timeOutBySender
///   disputa com decisão   → as duas partes pagam a taxa e o árbitro decide (giveRuling)
///   árbitro omisso        → não suportado: sem prazo, o valor fica retido
/// Saída: scripts/out/comparacaoKleros[_chicago].json
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import fs from "fs";
import path from "path";
import { TOKENS_POLYGON, carteira, definirSaldo, emFork, prepararFork } from "./lib/fork";
import { gasDoRecibo } from "./lib/chicago";

const DIA = 24 * 60 * 60;
const TIMEOUT_PAGAMENTO = 25 * DIA; // τ_exec (20 d) + Δt_insp (5 d) dos acordos medidos
const TIMEOUT_TAXA = 7 * DIA; // Δt5 dos acordos medidos
const PRECO_ARBITRAGEM = ethers.parseEther("0.01"); // valor simbólico; só a presença da transferência afeta o gás
const RULING_RECEBEDOR = 2n;
const RULING_DIVISAO = 0n;

async function main() {
  if (!emFork()) throw new Error("rode com FORK=1 e POLYGON_RPC_URL (fork da Polygon PoS)");
  const fork = await prepararFork();
  const usdc = TOKENS_POLYGON.usdc;

  const dono = await carteira("kleros:arbitro");
  const Arbitro = await ethers.getContractFactory("CentralizedArbitrator", dono);
  const arbitro = await Arbitro.deploy(PRECO_ARBITRAGEM);
  const gasArbitro = await gasDoRecibo((await arbitro.deploymentTransaction()!.wait())!);

  const Custodia = await ethers.getContractFactory("MultipleArbitrableTokenTransaction", dono);
  const custodia = await Custodia.deploy(await arbitro.getAddress(), "0x", TIMEOUT_TAXA);
  const gasCustodia = await gasDoRecibo((await custodia.deploymentTransaction()!.wait())!);

  const erc20 = (c: any) => new ethers.Contract(usdc, ["function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function decimals() view returns (uint8)"], c);
  const v = ethers.parseUnits("1000", Number(await erc20(ethers.provider).decimals()));
  const g = async (p: Promise<any>) => gasDoRecibo(await (await p).wait());

  let n = 0;
  /// Partes novas, pagador com exatamente v, approve e createTransaction.
  const nova = async () => {
    const rotulo = `kleros:${n++}`;
    const pagador = await carteira(`${rotulo}:pagador`);
    const recebedor = await carteira(`${rotulo}:recebedor`);
    await definirSaldo(usdc, pagador.address, v);
    const approve = await g(erc20(pagador).approve(await custodia.getAddress(), v));
    const id = await custodia.getCountTransactions();
    const criar = await g(custodia.connect(pagador).createTransaction(v, usdc, TIMEOUT_PAGAMENTO, recebedor.address, "meta"));
    return { pagador, recebedor, id, passos: [["approve", approve], ["createTransaction", criar]] as Array<[string, bigint]> };
  };

  const cenarios: Record<string, { passos: Array<{ etapa: string; gas: string }>; total: string; transacoes: number; atores: number }> = {};
  const registrar = (nome: string, passos: Array<[string, bigint]>, atores: number) => {
    cenarios[nome] = {
      passos: passos.map(([etapa, gas]) => ({ etapa, gas: gas.toString() })),
      total: passos.reduce((s, [, x]) => s + x, 0n).toString(),
      transacoes: passos.length, atores,
    };
  };

  // Aquecimento, fora da medição: a custódia do Kleros serve a várias transações, e a
  // primeira paga a gravação inicial do vetor de transações (cerca de 18 000 de gás a mais).
  // As medições abaixo refletem o contrato já em uso.
  const aquecimento = await nova();
  await (await custodia.connect(aquecimento.pagador).pay(aquecimento.id, v)).wait();

  // Liberação normal: o pagador paga o valor inteiro.
  const a = await nova();
  a.passos.push(["pay", await g(custodia.connect(a.pagador).pay(a.id, v))]);
  registrar("liberacaoNormal", a.passos, 2);

  // Liberação por prazo, sem disputa.
  const b = await nova();
  await time.increase(TIMEOUT_PAGAMENTO + 1);
  b.passos.push(["executeTransaction", await g(custodia.connect(b.recebedor).executeTransaction(b.id))]);
  registrar("liberacaoPorPrazo", b.passos, 2);

  // Inexecução: o pagador abre disputa, o recebedor não paga a taxa e perde por prazo.
  const c = await nova();
  c.passos.push(["payArbitrationFeeBySender", await g(custodia.connect(c.pagador).payArbitrationFeeBySender(c.id, { value: PRECO_ARBITRAGEM }))]);
  await time.increase(TIMEOUT_TAXA + 1);
  c.passos.push(["timeOutBySender", await g(custodia.connect(c.pagador).timeOutBySender(c.id))]);
  registrar("inexecucaoPorTaxa", c.passos, 2);

  // Disputa decidida a favor do recebedor (uma transferência do token).
  const d = await nova();
  d.passos.push(["payArbitrationFeeBySender", await g(custodia.connect(d.pagador).payArbitrationFeeBySender(d.id, { value: PRECO_ARBITRAGEM }))]);
  d.passos.push(["payArbitrationFeeByReceiver", await g(custodia.connect(d.recebedor).payArbitrationFeeByReceiver(d.id, { value: PRECO_ARBITRAGEM }))]);
  const disputaD = (await custodia.transactions(d.id)).disputeId;
  d.passos.push(["giveRuling (recebedor)", await g(arbitro.connect(dono).giveRuling(disputaD, RULING_RECEBEDOR))]);
  registrar("disputaDecisaoIntegral", d.passos, 3);

  // Disputa sem vencedor (ruling 0): o contrato divide o valor e as taxas ao meio.
  const e = await nova();
  e.passos.push(["payArbitrationFeeBySender", await g(custodia.connect(e.pagador).payArbitrationFeeBySender(e.id, { value: PRECO_ARBITRAGEM }))]);
  e.passos.push(["payArbitrationFeeByReceiver", await g(custodia.connect(e.recebedor).payArbitrationFeeByReceiver(e.id, { value: PRECO_ARBITRAGEM }))]);
  const disputaE = (await custodia.transactions(e.id)).disputeId;
  e.passos.push(["giveRuling (divisão)", await g(arbitro.connect(dono).giveRuling(disputaE, RULING_DIVISAO))]);
  registrar("disputaDivisao", e.passos, 3);

  // Conservação: o contrato não pode reter USDC depois dos cenários encerrados.
  const retido = await erc20(ethers.provider).balanceOf(await custodia.getAddress());
  if (retido !== 0n) throw new Error(`saldo residual na custódia: ${retido}`);

  const regras = (process.env.REGRAS ?? "").toLowerCase() === "chicago" ? "chicago" : "hardhat";
  const resultado = {
    data: new Date().toISOString(), fork, regrasDeGas: regras, token: usdc, v: v.toString(),
    origem: "kleros/kleros-interaction@faf6faa53d39a106837f8ca22f12d2ae5227bd41, solc 0.4.24, otimizador 200",
    parametros: { timeoutPayment: TIMEOUT_PAGAMENTO, feeTimeout: TIMEOUT_TAXA, precoArbitragemWei: PRECO_ARBITRAGEM.toString() },
    implantacaoCustodia: gasCustodia.toString(),
    implantacaoArbitroCentralizado: gasArbitro.toString(),
    cenarios,
    naoSuportados: {
      arbitroOmisso: "sem prazo para a decisão depois que as duas partes pagam a taxa; o valor fica retido até o árbitro decidir",
      inexecucaoSemDisputa: "não há devolução por prazo ao pagador; o prazo de pagamento libera o valor ao recebedor",
    },
  };
  console.log(JSON.stringify(resultado, null, 2));
  const out = path.join(__dirname, "out", regras === "chicago" ? "comparacaoKleros_chicago.json" : "comparacaoKleros.json");
  fs.writeFileSync(out, JSON.stringify(resultado, null, 2));
  console.log(`registro em ${out}`);
}

main().catch((e) => { console.error(e); process.exit(1); });

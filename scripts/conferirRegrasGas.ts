/// Confere se o Hardhat cobra o gás com as mesmas regras da rede bifurcada: compara o gás
/// de implantação do MellowProtocol estimado pela própria rede, no bloco do fork, com o
/// estimado pelo Hardhat no fork. Na Polygon PoS, essa comparação revelou as regras do
/// hardfork Chicago (RELATORIO_EXPERIMENTOS.md, Seção 3.0).
///
///   FORK=1 REDE=ethereum ETHEREUM_RPC_URL=... npx hardhat run scripts/conferirRegrasGas.ts
///
/// Na Arbitrum, o gás da rede soma a parcela de L1 ao de execução; o script registra também
/// a decomposição do NodeInterface (0x...C8), para comparar a diferença com essa parcela.
///
/// Saída: scripts/out/conferenciaRegras_<rede>.json
import { ethers } from "hardhat";
import fs from "fs";
import path from "path";
import { USDC_POR_REDE, redeFork } from "./lib/fork";

async function main() {
  const rede = redeFork();
  const url = process.env[`${rede.toUpperCase()}_RPC_URL`]!;
  const blocoFork = (await ethers.provider.getBlock("latest"))!;
  await ethers.provider.send("hardhat_mine", ["0x1"]);
  const remoto = new ethers.JsonRpcProvider(url, undefined, { staticNetwork: true });
  const t = blocoFork.timestamp;
  const DIA = 86400;
  const end = (i: number) => ethers.getAddress("0x" + (0x1000 + i).toString(16).padStart(40, "0"));
  const F = await ethers.getContractFactory("MellowProtocol");
  const tx = await F.getDeployTransaction(
    end(1), end(2), 1_000_000n, t + 3 * DIA, t + 6 * DIA, t + 20 * DIA, 5 * DIA,
    "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi", USDC_POR_REDE[rede], end(3), end(4), 7 * DIA, 4 * DIA
  );
  const from = end(9);
  const tag = ethers.toQuantity(blocoFork.number);
  // Menor limite de gás com que a criação não reverte, por busca binária com eth_call.
  // Não depende do algoritmo de eth_estimateGas de cada cliente, que pode acrescentar margem.
  const minimo = async (chamar: (gas: bigint) => Promise<unknown>) => {
    let lo = 21_000n, hi = 10_000_000n;
    while (lo < hi) {
      const m = (lo + hi) / 2n;
      try { await chamar(m); hi = m; } catch { lo = m + 1n; }
    }
    return lo;
  };
  const local = await minimo((gas) => ethers.provider.send("eth_call", [{ from, data: tx.data, gas: ethers.toQuantity(gas) }, "latest"]));
  let real: bigint;
  let detalhe = "";
  if (rede === "arbitrum") {
    // Na Arbitrum, eth_estimateGas soma a parcela de L1; NodeInterface separa as duas.
    const ni = new ethers.Contract("0x00000000000000000000000000000000000000C8",
      ["function gasEstimateComponents(address,bool,bytes) payable returns (uint64,uint64,uint256,uint256)"], remoto);
    const [total, l1] = await ni.gasEstimateComponents.staticCall(ethers.ZeroAddress, true, tx.data, { from, blockTag: tag });
    // Mesmo sem preço de gás, o eth_call da Arbitrum reserva a parcela de L1. A diferença em
    // relação ao Hardhat é comparada com essa parcela, que o NodeInterface devolve com margem.
    real = await minimo((gas) => remoto.send("eth_call", [{ from, data: tx.data, gas: ethers.toQuantity(gas) }, tag]));
    detalhe = `NodeInterface: estimativa total ${total}, parcela L1 ${l1}, execução estimada ${total - l1}`;
  } else {
    real = await minimo((gas) => remoto.send("eth_call", [{ from, data: tx.data, gas: ethers.toQuantity(gas) }, tag]));
    detalhe = `eth_estimateGas da rede: ${BigInt(await remoto.send("eth_estimateGas", [{ from, data: tx.data }, tag]))}`;
  }
  const resultado = { data: new Date().toISOString(), rede, bloco: blocoFork.number, estimativaHardhat: local.toString(), estimativaRede: real.toString(), diferenca: (real - local).toString(), detalhe };
  console.log(JSON.stringify(resultado));
  fs.writeFileSync(path.join(__dirname, "out", `conferenciaRegras_${rede}.json`), JSON.stringify(resultado, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });

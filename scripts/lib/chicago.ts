/// Recálculo do gás de uma transação da rede local do Hardhat com as regras de
/// armazenamento do hardfork Chicago da Polygon PoS (PIP-88), em vigor na Amoy desde
/// 14/05/2026 e na rede principal desde 21/05/2026.
///
/// O Hardhat executa com a tabela de gás do Ethereum (EIP-2929, EIP-2200, EIP-3529).
/// O Chicago muda quatro valores ligados ao primeiro acesso a uma posição de armazenamento:
///
///   constante                         Ethereum   Chicago
///   leitura fria (COLD_SLOAD_COST)     2 100      5 460
///   escrita fria (COLD_SSTORE_COST)    2 100      2 940
///   reembolso por limpeza              4 800      3 960
///   reembolso por restauração          2 800      1 960   (posição que já era não nula)
///
/// A parcela de reescrita de posição não nula (SSTORE_RESET_GAS − COLD_SSTORE_COST)
/// passa de 2 900 para 2 060. O restante da tabela não muda.
///
/// O recálculo percorre o traço opcode a opcode (debug_traceTransaction), classifica cada
/// SLOAD e SSTORE pelo custo cobrado pelo Hardhat e reconstrói os reembolsos a partir dos
/// valores das posições. Antes de aplicar as regras do Chicago, confere que o mesmo modelo
/// reproduz exatamente o gasUsed do Hardhat; se não reproduzir, a função falha.
import { ethers, network } from "hardhat";

type Regras = { frio: number; frioEscrita: number; limpeza: number; restauraNaoNulo: number };
const ETHEREUM: Regras = { frio: 2100, frioEscrita: 2100, limpeza: 4800, restauraNaoNulo: 2800 };
const CHICAGO: Regras = { frio: 5460, frioEscrita: 2940, limpeza: 3960, restauraNaoNulo: 1960 };
const RESTAURA_NULO = 19900;

export type Reprecificacao = {
  gasHardhat: number;
  gasChicago: number;
  leiturasFrias: number;
  escritasFrias: number;
  reescritas: number;
  reembolsoHardhat: number;
  reembolsoChicago: number;
};

function reembolso(r: Regras, original: bigint, atual: bigint, novo: bigint): number {
  if (atual === novo) return 0;
  let x = 0;
  if (original === atual) {
    if (original !== 0n && novo === 0n) x += r.limpeza;
  } else {
    if (original !== 0n) {
      if (atual === 0n) x -= r.limpeza;
      if (novo === 0n) x += r.limpeza;
    }
    if (original === novo) x += original === 0n ? RESTAURA_NULO : r.restauraNaoNulo;
  }
  return x;
}

export async function reprecificarChicago(hash: string): Promise<Reprecificacao> {
  const tx = await ethers.provider.getTransaction(hash);
  const recibo = await ethers.provider.getTransactionReceipt(hash);
  if (!tx || !recibo) throw new Error(`transação ${hash} não encontrada`);
  const traco: any = await network.provider.send("debug_traceTransaction", [hash, { disableMemory: true, disableStorage: true }]);
  const logs: any[] = traco.structLogs;
  const gasHardhat = Number(recibo.gasUsed);
  const blocoAnterior = recibo.blockNumber - 1;

  // Contexto de armazenamento por profundidade: CALL e STATICCALL mudam para o destino;
  // DELEGATECALL e CALLCODE mantêm o armazenamento de quem chama.
  const contextos: string[] = [(tx.to ?? recibo.contractAddress!).toLowerCase()];
  const atual = new Map<string, bigint>();
  const originais = new Map<string, bigint>();
  const original = async (endereco: string, slot: string) => {
    const k = `${endereco}:${slot}`;
    if (!originais.has(k)) {
      originais.set(k, endereco.startsWith("novo:") || (recibo.contractAddress && endereco === recibo.contractAddress.toLowerCase())
        ? 0n
        : BigInt(await ethers.provider.getStorage(endereco, slot, blocoAnterior)));
    }
    return originais.get(k)!;
  };

  let leiturasFrias = 0, escritasFrias = 0, reescritas = 0, reembolsoE = 0, reembolsoC = 0;
  for (let i = 0; i < logs.length; i++) {
    const l = logs[i];
    const prox = logs[i + 1];
    const contexto = contextos[l.depth - 1];
    const pilha: string[] = l.stack ?? [];
    // Hardhat devolve a pilha em hexadecimal, com ou sem o prefixo 0x.
    const topo = (n: number) => { const v = pilha[pilha.length - 1 - n]; return v.startsWith("0x") ? v : "0x" + v; };

    if (prox && prox.depth === l.depth + 1) {
      if (l.op === "CALL" || l.op === "STATICCALL") contextos[l.depth] = ethers.getAddress("0x" + BigInt(topo(1)).toString(16).padStart(40, "0")).toLowerCase();
      else if (l.op === "DELEGATECALL" || l.op === "CALLCODE") contextos[l.depth] = contexto;
      // Contrato criado na própria transação: todas as posições começam em zero.
      else if (l.op === "CREATE" || l.op === "CREATE2") contextos[l.depth] = `novo:${i}`;
      else throw new Error(`${l.op} com subchamada não suportado no recálculo`);
    }

    if (l.op === "SLOAD") {
      const slot = ethers.toBeHex(BigInt(topo(0)), 32);
      if (l.gasCost === 2100) leiturasFrias++;
      else if (l.gasCost !== 100) throw new Error(`SLOAD com custo inesperado ${l.gasCost}`);
      const k = `${contexto}:${slot}`;
      if (!atual.has(k)) atual.set(k, await original(contexto, slot));
    } else if (l.op === "SSTORE") {
      const slot = ethers.toBeHex(BigInt(topo(0)), 32);
      const novo = BigInt(topo(1));
      const k = `${contexto}:${slot}`;
      const orig = await original(contexto, slot);
      const cur = atual.has(k) ? atual.get(k)! : orig;
      // Custos possíveis no Hardhat: 100, 2 900 ou 20 000, mais 2 100 se a posição estava fria.
      const fria = [2200, 5000, 22100].includes(l.gasCost);
      const base = fria ? l.gasCost - 2100 : l.gasCost;
      if (![100, 2900, 20000].includes(base)) throw new Error(`SSTORE com custo inesperado ${l.gasCost}`);
      if (fria) escritasFrias++;
      if (base === 2900) reescritas++;
      reembolsoE += reembolso(ETHEREUM, orig, cur, novo);
      reembolsoC += reembolso(CHICAGO, orig, cur, novo);
      atual.set(k, novo);
    }
  }

  // Gás antes do reembolso, pelo modelo: o reembolso é limitado a 1/5 do gás usado.
  const antesE = reembolsoE <= Math.floor((gasHardhat + reembolsoE) / 5) ? gasHardhat + reembolsoE : Math.ceil((gasHardhat * 5) / 4);
  if (antesE - Math.min(reembolsoE, Math.floor(antesE / 5)) !== gasHardhat) {
    throw new Error(`modelo não reproduz o gasUsed do Hardhat em ${hash}`);
  }
  // Conferência adicional fora da criação de contrato: o traço dá o gás executado.
  if (tx.to !== null && logs.length > 0) {
    const ultimo = logs[logs.length - 1];
    const executado = logs[0].gas - (ultimo.gas - ultimo.gasCost);
    const intrinseco = Number(tx.gasLimit) - logs[0].gas;
    if (intrinseco + executado !== antesE) {
      throw new Error(`gás antes do reembolso divergente em ${hash}: traço ${intrinseco + executado}, modelo ${antesE}`);
    }
  }

  const delta = leiturasFrias * (CHICAGO.frio - ETHEREUM.frio)
    + escritasFrias * (CHICAGO.frioEscrita - ETHEREUM.frioEscrita)
    - reescritas * (CHICAGO.frioEscrita - ETHEREUM.frioEscrita);
  const antesC = antesE + delta;
  const gasChicago = antesC - Math.min(reembolsoC, Math.floor(antesC / 5));
  return { gasHardhat, gasChicago, leiturasFrias, escritasFrias, reescritas, reembolsoHardhat: reembolsoE, reembolsoChicago: reembolsoC };
}

/// Gás de um recibo segundo as regras escolhidas pela variável REGRAS: "chicago" aplica o
/// recálculo acima; qualquer outro valor (ou nenhum) devolve o gasUsed do Hardhat.
export async function gasDoRecibo(recibo: { hash: string; gasUsed: bigint }): Promise<bigint> {
  if ((process.env.REGRAS ?? "").toLowerCase() !== "chicago") return recibo.gasUsed;
  return BigInt((await reprecificarChicago(recibo.hash)).gasChicago);
}

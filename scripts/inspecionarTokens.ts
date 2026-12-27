/// Inspeção dos tokens de custódia candidatos no fork da Polygon PoS.
///
/// Para cada token, registra nome, símbolo, casas decimais, oferta total, o endereço
/// de implementação (slot EIP-1967, quando é um proxy) e a presença, no bytecode da
/// implementação, dos seletores das funções de lista de bloqueio, de congelamento,
/// de pausa e de taxa. A presença de um seletor indica que a função existe no código
/// implantado; quando a função é de leitura, o valor também é consultado.
///
/// Execução:
///   FORK=1 POLYGON_RPC_URL=... npx hardhat run scripts/inspecionarTokens.ts
/// Saída: scripts/out/inspecaoTokens.json
import { ethers } from "hardhat";
import fs from "fs";
import path from "path";
import { TOKENS_POLYGON, emFork, prepararFork } from "./lib/fork";


const SLOT_IMPLEMENTACAO = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const SLOT_ADMIN = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";
// Proxies antigos da Circle (FiatTokenProxy, padrão Zeppelin OS) guardam a implementação neste slot.
const SLOT_IMPLEMENTACAO_ZOS = "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3";

const ASSINATURAS = [
  // lista de bloqueio
  "blacklist(address)", "unBlacklist(address)", "isBlacklisted(address)", "blacklister()",
  "addBlackList(address)", "removeBlackList(address)", "isBlackListed(address)",
  "addToBlacklist(address)", "removeFromBlacklist(address)",
  "addToBlocklist(address)", "isBlocked(address)", "blockAccount(address)",
  // congelamento e confisco
  "freeze(address)", "unfreeze(address)", "isFrozen(address)", "frozen(address)",
  "wipeFrozenAddress(address)", "destroyBlackFunds(address)",
  // pausa
  "pause()", "unpause()", "paused()", "pauser()", "PAUSER_ROLE()",
  // papéis e propriedade
  "owner()", "hasRole(bytes32,address)", "BLACKLISTER_ROLE()", "FREEZER_ROLE()", "MINTER_ROLE()",
  // registro externo de acesso, consultado a cada transferência
  "accessRegistry()", "accessRegistryUpdate(address)",
  // recuperação de saldo por papel administrativo
  "recoverTokens(address,uint256)", "BURNER_ROLE()", "RECOVERY_ROLE()",
  // taxa na transferência
  "fee()", "transferFee()", "feeRate()", "basisPointsRate()", "setFee(uint256)",
];

/// Quando o token consulta um registro externo de acesso, verifica se dois endereços
/// novos, sem nenhuma inscrição, têm acesso. Se não tiverem, o registro é uma lista de
/// permissão: só endereços inscritos pelo emissor podem transferir ou receber.
async function inspecionarRegistro(registro: string) {
  const r = new ethers.Contract(registro, [
    "function hasAccess(address,address,bytes) view returns (bool)",
    "function getAccessList() view returns (address[])",
    "function paused() view returns (bool)",
  ], ethers.provider);
  const a = ethers.Wallet.createRandom().address;
  const b = ethers.Wallet.createRandom().address;
  const info: any = { registro };
  try { info.acessoEnderecosNovos = await r.hasAccess(a, b, "0x"); } catch { info.acessoEnderecosNovos = "leitura reverteu"; }
  try { info.tamanhoListaAcesso = (await r.getAccessList()).length; } catch { info.tamanhoListaAcesso = "leitura reverteu"; }
  try { info.registroPausado = await r.paused(); } catch { /* sem pausa própria */ }
  return info;
}

function temSeletor(codigo: string, seletor: string): boolean {
  const s = seletor.slice(2).toLowerCase();
  // PUSH4 seletor; seletores com zeros à esquerda podem aparecer como PUSH3 ou PUSH2.
  if (codigo.includes("63" + s)) return true;
  if (s.startsWith("00") && codigo.includes("62" + s.slice(2))) return true;
  if (s.startsWith("0000") && codigo.includes("61" + s.slice(4))) return true;
  return false;
}

async function lerEndereco(slotValor: string): Promise<string | null> {
  const a = ethers.getAddress("0x" + slotValor.slice(-40));
  return a === ethers.ZeroAddress ? null : a;
}

async function main() {
  if (!emFork()) throw new Error("Rode com FORK=1 na rede hardhat");
  const { bloco, dataBloco } = await prepararFork();
  const erc20 = ["function name() view returns (string)", "function symbol() view returns (string)",
    "function decimals() view returns (uint8)", "function totalSupply() view returns (uint256)"];
  const resultado: any = { bloco, dataBloco, tokens: {} };

  for (const [rotulo, endereco] of Object.entries(TOKENS_POLYGON)) {
    const t = new ethers.Contract(endereco, erc20, ethers.provider);
    const impl1967 = await lerEndereco(await ethers.provider.getStorage(endereco, SLOT_IMPLEMENTACAO));
    const implZos = await lerEndereco(await ethers.provider.getStorage(endereco, SLOT_IMPLEMENTACAO_ZOS));
    const admin = await lerEndereco(await ethers.provider.getStorage(endereco, SLOT_ADMIN));
    const implementacao = impl1967 ?? implZos;
    const codigo = (await ethers.provider.getCode(implementacao ?? endereco)).toLowerCase();

    const funcoes: Record<string, any> = {};
    for (const assinatura of ASSINATURAS) {
      const seletor = ethers.id(assinatura).slice(0, 10);
      if (!temSeletor(codigo, seletor)) continue;
      const leituraSemArgumento = assinatura.endsWith("()") && !/^(pause|unpause)\(/.test(assinatura);
      if (leituraSemArgumento) {
        try {
          const r = await ethers.provider.call({ to: endereco, data: seletor });
          funcoes[assinatura] = r.length === 66 ? r : `bytes(${(r.length - 2) / 2})`;
        } catch {
          funcoes[assinatura] = "presente (leitura reverteu)";
        }
      } else {
        funcoes[assinatura] = "presente";
      }
    }

    let registroAcesso: any = undefined;
    if ("accessRegistry()" in funcoes && typeof funcoes["accessRegistry()"] === "string" && funcoes["accessRegistry()"].length === 66) {
      registroAcesso = await inspecionarRegistro(ethers.getAddress("0x" + funcoes["accessRegistry()"].slice(-40)));
    }

    resultado.tokens[rotulo] = {
      endereco,
      nome: await t.name(),
      simbolo: await t.symbol(),
      decimais: Number(await t.decimals()),
      ofertaTotal: (await t.totalSupply()).toString(),
      proxy: implementacao !== null,
      implementacao,
      adminProxy: admin,
      tamanhoBytecodeImplementacao: (codigo.length - 2) / 2,
      funcoes,
      registroAcesso,
    };
    console.log(`\n== ${rotulo} ${endereco}`);
    console.log(resultado.tokens[rotulo]);
  }

  const out = path.join(__dirname, "out", "inspecaoTokens.json");
  fs.writeFileSync(out, JSON.stringify(resultado, null, 2));
  console.log(`\nregistro em ${out}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });

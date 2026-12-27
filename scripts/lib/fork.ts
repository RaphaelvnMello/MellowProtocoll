/// Funções comuns aos scripts que rodam no fork da Polygon PoS (FORK=1).
import { ethers, network } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import type { Interface } from "ethers";
import { gasDoRecibo } from "./chicago";

/// Tokens de custódia comparados na Polygon PoS.
export const TOKENS_POLYGON: Record<string, string> = {
  usdc: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", // USDC nativo (Circle)
  brz: "0x4ed141110f6eeeaba9a1df36d8c26f684d2475dc", // BRZ (Transfero)
  brl1: "0x5C067C80C00eCd2345b05E83A3e758eF799C40B5", // BRL1
};

export const ERC20_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function transfer(address,uint256) returns (bool)",
];

export function emFork(): boolean {
  return network.name === "hardhat" && process.env.FORK === "1";
}

/// O Hardhat trata o bloco bifurcado como histórico e só lê o estado dele a partir
/// de um bloco local. Um bloco vazio minerado por cima resolve isso.
export async function prepararFork() {
  const bloco = await ethers.provider.getBlock("latest");
  await network.provider.send("hardhat_mine", ["0x1"]);
  return { bloco: bloco!.number, dataBloco: new Date(bloco!.timestamp * 1000).toISOString() };
}

/// Carteira determinística, sem histórico na rede e com saldo de POL para o gás.
/// Cada acordo medido usa carteiras próprias, para que todas as contas partam de saldo
/// zero no token, como na medição de referência com um MockERC20 novo por acordo.
export async function carteira(rotulo: string) {
  const w = new ethers.Wallet(ethers.id(`mellowprotocol:${rotulo}`), ethers.provider);
  await network.provider.send("hardhat_setBalance", [w.address, "0x56BC75E2D63100000"]); // 100 POL
  return w;
}

export async function personificar(endereco: string) {
  await network.provider.send("hardhat_impersonateAccount", [endereco]);
  await network.provider.send("hardhat_setBalance", [endereco, "0x56BC75E2D63100000"]);
  return ethers.getSigner(endereco);
}

export const CID_SPEC = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
const DIA = 24 * 60 * 60;

const slotDescoberto = new Map<string, (conta: string) => string>();

/// Grava diretamente no armazenamento do token o saldo de `conta`. O slot do mapeamento
/// de saldos é descoberto por tentativa: o valor é escrito em cada candidato e mantido
/// só onde `balanceOf` passa a devolvê-lo. Cobre o leiaute do Solidity (mapeamento em
/// slot sequencial ou em namespace ERC-7201) e o do Vyper.
export async function definirSaldo(tokenEndereco: string, conta: string, valor: bigint) {
  const token = new ethers.Contract(tokenEndereco, ERC20_ABI, ethers.provider);
  const coder = ethers.AbiCoder.defaultAbiCoder();
  const valorHex = ethers.toBeHex(valor, 32);

  const conhecido = slotDescoberto.get(tokenEndereco);
  if (conhecido) {
    await network.provider.send("hardhat_setStorageAt", [tokenEndereco, conhecido(conta), valorHex]);
    if ((await token.balanceOf(conta)) !== valor) throw new Error(`saldo não gravado em ${tokenEndereco}`);
    return;
  }

  const ERC7201_ERC20 = 0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00n;
  const bases: bigint[] = [...Array.from({ length: 256 }, (_, i) => BigInt(i)), ERC7201_ERC20];
  const leiautes: Array<(base: bigint) => (c: string) => string> = [
    (base) => (c) => ethers.keccak256(coder.encode(["address", "uint256"], [c, base])),
    (base) => (c) => ethers.keccak256(coder.encode(["uint256", "address"], [base, c])),
  ];
  for (const base of bases) {
    for (const leiaute of leiautes) {
      const slotDe = leiaute(base);
      const slot = slotDe(conta);
      const anterior = await ethers.provider.getStorage(tokenEndereco, slot);
      await network.provider.send("hardhat_setStorageAt", [tokenEndereco, slot, valorHex]);
      if ((await token.balanceOf(conta)) === valor) {
        slotDescoberto.set(tokenEndereco, slotDe);
        return;
      }
      await network.provider.send("hardhat_setStorageAt", [tokenEndereco, slot, anterior]);
    }
  }
  throw new Error(`slot de saldos não encontrado em ${tokenEndereco}`);
}

/// Implanta um acordo novo com P padrão (os prazos de test/fixtures.ts), carteiras novas
/// e o contratante com exatamente v no token. Com `enderecoToken` nulo, usa um MockERC20
/// novo; caso contrário, o token real do fork, com o saldo gravado no armazenamento.
/// Devolve também o gás da implantação e do approve de v ao contrato.
export async function implantarAcordo(rotulo: string, enderecoToken: string | null) {
  const [contratante, prestador, arbitragem, arbitragemSubstituta] = await Promise.all(
    ["contratante", "prestador", "arbitro", "substituto"].map((p) => carteira(`${rotulo}:${p}`))
  );

  let tokenEndereco: string;
  if (enderecoToken === null) {
    const mock = await (await ethers.getContractFactory("MockERC20")).deploy("Mock USD", "mUSD", 6);
    tokenEndereco = await mock.getAddress();
  } else {
    tokenEndereco = enderecoToken;
  }
  const token = new ethers.Contract(tokenEndereco, ERC20_ABI, ethers.provider);
  const decimals = Number(await token.decimals());
  const v = ethers.parseUnits("1000", decimals);

  if (enderecoToken === null) {
    const mock = await ethers.getContractAt("MockERC20", tokenEndereco);
    await (await mock.mint(contratante.address, v)).wait();
  } else {
    await definirSaldo(tokenEndereco, contratante.address, v);
  }

  const agora = await time.latest();
  const Mellow = await ethers.getContractFactory("MellowProtocol", contratante);
  const mellow = await Mellow.deploy(
    contratante.address, prestador.address, v,
    agora + 3 * DIA, agora + 6 * DIA, agora + 20 * DIA, 5 * DIA,
    CID_SPEC, tokenEndereco, arbitragem.address, arbitragemSubstituta.address, 7 * DIA, 4 * DIA
  );
  const deployGas = await gasDoRecibo((await mellow.deploymentTransaction()!.wait())!);
  const approveGas = await gasDoRecibo(await (await (token.connect(contratante) as any).approve(await mellow.getAddress(), v)).wait());
  return { mellow, token, contratante, prestador, arbitragem, arbitragemSubstituta, v, deployGas, approveGas };
}

/// Motivo da reversão, para registro. Devolve o nome do erro customizado do protocolo
/// quando houver, ou a mensagem de texto do token.
export function motivo(e: any, iface?: Interface): string {
  const dados: string | undefined = e?.data ?? e?.error?.data ?? e?.info?.error?.data;
  if (dados && iface) {
    try {
      const p = iface.parseError(dados);
      if (p && p.name === "Error") return String(p.args[0]);
      if (p && p.name === "Panic") return `Panic(${p.args[0]})`;
      if (p) return p.name;
    } catch { /* não é erro do protocolo */ }
  }
  const m: string = e?.shortMessage ?? e?.reason ?? e?.message ?? String(e);
  const texto = m.match(/reverted with reason string '([^']+)'/);
  if (texto) return texto[1];
  const custom = m.match(/reverted with custom error '([^']+)'/);
  if (custom) return custom[1];
  return m.split("\n")[0];
}

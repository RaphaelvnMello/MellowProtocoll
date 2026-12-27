import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

export const DIA = 24 * 60 * 60;
export const CID_SPEC = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

/// Vetor P completo, na ordem dos argumentos do construtor.
export type ParametrosP = {
  contratante: string;
  prestador: string;
  v: bigint;
  tauAceite: bigint | number;
  tauFinanc: bigint | number;
  tauExec: bigint | number;
  deltaTInsp: bigint | number;
  cidSpec: string;
  token: string;
  arbitragem: string;
  arbitragemSubstituta: string;
  deltaT5: bigint | number;
  deltaT6: bigint | number;
};

/// P padrão das suítes: prazos relativos ao último bloco (τ_aceite = +3 dias,
/// τ_financ = +6, τ_exec = +20, Δt_insp = 5 dias) e janelas de arbitragem
/// Δt5 = 7 dias e Δt6 = 4 dias. Os dois prazos dos árbitros têm valores
/// diferentes para que uma troca entre eles seja detectada nas fronteiras.
/// Signers: [0] αc, [1] αp, [2] αa, [3] terceiro, [4] αa2.
export async function parametrosPadrao(token: string, sobrescrever: Partial<ParametrosP> = {}): Promise<ParametrosP> {
  const [contratante, prestador, arbitragem, , arbitragemSubstituta] = await ethers.getSigners();
  const agora = await time.latest();
  return {
    contratante: contratante.address,
    prestador: prestador.address,
    v: ethers.parseUnits("1000", 6),
    tauAceite: agora + 3 * DIA,
    tauFinanc: agora + 6 * DIA,
    tauExec: agora + 20 * DIA,
    deltaTInsp: 5 * DIA,
    cidSpec: CID_SPEC,
    token,
    arbitragem: arbitragem.address,
    arbitragemSubstituta: arbitragemSubstituta.address,
    deltaT5: 7 * DIA,
    deltaT6: 4 * DIA,
    ...sobrescrever,
  };
}

export function argumentosConstrutor(p: ParametrosP) {
  return [
    p.contratante,
    p.prestador,
    p.v,
    p.tauAceite,
    p.tauFinanc,
    p.tauExec,
    p.deltaTInsp,
    p.cidSpec,
    p.token,
    p.arbitragem,
    p.arbitragemSubstituta,
    p.deltaT5,
    p.deltaT6,
  ];
}

/// Implanta o MellowProtocol com o vetor P informado.
export async function implantar(p: ParametrosP) {
  const mellow = await ethers.deployContract("MellowProtocol", argumentosConstrutor(p));
  await mellow.waitForDeployment();
  return mellow;
}

/// Fixture padrão de deploy, reutilizada por todas as suítes de teste
/// (nominal, accessControl, watchdog, reentrancy). Segue o roteiro: token
/// mock ERC-20 + approve prévio do contratante, parâmetros P completos.
export async function deployMellowProtocolFixture() {
  const [contratante, prestador, arbitragem, outro, arbitragemSubstituta] = await ethers.getSigners();

  const decimals = 6;
  const valorServico = ethers.parseUnits("1000", decimals); // v

  const MockERC20 = await ethers.getContractFactory("MockERC20");
  const token = await MockERC20.deploy("Mock USD", "mUSD", decimals);
  await token.waitForDeployment();

  await token.mint(contratante.address, valorServico);
  await token.mint(outro.address, valorServico);

  const p = await parametrosPadrao(await token.getAddress(), { v: valorServico });
  const mellow = await implantar(p);

  await token.connect(contratante).approve(await mellow.getAddress(), valorServico);

  return {
    mellow,
    token,
    contratante,
    prestador,
    arbitragem,
    arbitragemSubstituta,
    outro,
    valorServico,
    tauAceite: Number(p.tauAceite),
    tauFinanc: Number(p.tauFinanc),
    tauExec: Number(p.tauExec),
    deltaTInsp: Number(p.deltaTInsp),
    deltaT5: Number(p.deltaT5),
    deltaT6: Number(p.deltaT6),
    cidSpec: p.cidSpec,
    decimals,
  };
}

/// Avança o estado até EM_EXECUCAO via σ1, σ2, σ3 (encadeamento comum a
/// várias suítes). Assume `approve` já concedido pela fixture acima.
export async function avancarAteEmExecucao(ctx: Awaited<ReturnType<typeof deployMellowProtocolFixture>>) {
  const { mellow, prestador, contratante } = ctx;
  await mellow.connect(prestador).aceitar();
  await mellow.connect(contratante).financiar();
  await mellow.connect(prestador).iniciarExecucao();
}

/// Avança o estado até ENTREGUE via σ1, σ2, σ3, σ4.
export async function avancarAteEntregue(
  ctx: Awaited<ReturnType<typeof deployMellowProtocolFixture>>,
  cids: string[] = ["bafybeih_entrega_cid_1"]
) {
  await avancarAteEmExecucao(ctx);
  await ctx.mellow.connect(ctx.prestador).confirmarEntrega(cids);
}

/// Avança o estado até EM_DISPUTA via σ1, σ2, σ3, σ4, σ6.
export async function avancarAteEmDisputa(
  ctx: Awaited<ReturnType<typeof deployMellowProtocolFixture>>,
  cids: string[] = ["bafybeih_disputa_cid_1"]
) {
  await avancarAteEntregue(ctx);
  await ctx.mellow.connect(ctx.contratante).abrirDisputa(cids);
}

/// Avança o estado até CONCLUIDO via σ1, σ2, σ3, σ4, σ5 (caminho nominal).
export async function avancarAteConcluido(ctx: Awaited<ReturnType<typeof deployMellowProtocolFixture>>) {
  await avancarAteEntregue(ctx);
  await ctx.mellow.connect(ctx.contratante).aprovarPagamento();
}

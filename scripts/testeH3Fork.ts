/// Premissa H3 com o código real dos tokens, no fork da Polygon PoS.
///
/// H3 supõe que as transferências do token às partes não revertem. USDC e BRZ têm lista
/// de bloqueio (blacklist, operada pelo endereço `blacklister()`) e pausa (operada por
/// `pauser()`). Este script personifica esses endereços no fork e executa quatro cenários
/// para cada token:
///   1. prestador bloqueado em ENTREGUE: σ5 e σ7 (Δt4) revertem; a única saída é uma
///      disputa decidida com valor 0 ao prestador;
///   2. prestador bloqueado em EM_DISPUTA, sem decisão: a divisão igual reverte e o
///      acordo só termina depois que o emissor desbloqueia o prestador;
///   3. o próprio contrato bloqueado: todas as saídas revertem, e o valor fica retido
///      até o desbloqueio;
///   4. token pausado: σ5 reverte durante a pausa e é aceito depois dela.
///
/// Execução:
///   FORK=1 POLYGON_RPC_URL=... npx hardhat run scripts/testeH3Fork.ts
/// Saída: scripts/out/testeH3Fork.json
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import fs from "fs";
import path from "path";
import { CID_SPEC, TOKENS_POLYGON, emFork, implantarAcordo, motivo, personificar, prepararFork } from "./lib/fork";

const ESTADOS = ["CRIADO", "ACEITO", "FINANCIADO", "EM_EXECUCAO", "ENTREGUE", "EM_DISPUTA", "CONCLUIDO", "CANCELADO"];
const CONTROLES_ABI = [
  "function blacklister() view returns (address)",
  "function pauser() view returns (address)",
  "function blacklist(address)",
  "function unBlacklist(address)",
  "function pause()",
  "function unpause()",
];

type Registro = { etapa: string; resultado: string; estado: string; saldoContrato: string; saldoContratante: string; saldoPrestador: string };

async function main() {
  if (!emFork()) throw new Error("Rode com FORK=1 na rede hardhat");
  const fork = await prepararFork();
  const iface = (await ethers.getContractFactory("MellowProtocol")).interface;
  const resultado: any = { data: new Date().toISOString(), fork, tokens: {} };

  for (const rotulo of ["usdc", "brz"]) {
    const endereco = TOKENS_POLYGON[rotulo];
    const leitura = new ethers.Contract(endereco, CONTROLES_ABI, ethers.provider);
    const blacklister = await personificar(await leitura.blacklister());
    const pauser = await personificar(await leitura.pauser());
    const comoBlacklister = leitura.connect(blacklister) as any;
    const comoPauser = leitura.connect(pauser) as any;
    const cenarios: Record<string, Registro[]> = {};
    console.log(`\n######## ${rotulo} ########`);

    const novo = async (cenario: string) => {
      const a = await implantarAcordo(`h3:${rotulo}:${cenario}`, endereco);
      const regs: Registro[] = [];
      cenarios[cenario] = regs;
      const enderecoMellow = await a.mellow.getAddress();
      const passo = async (etapa: string, acao: () => Promise<any>) => {
        let r = "aceita";
        try {
          await (await acao()).wait();
        } catch (e) {
          r = `reverte: ${motivo(e, iface)}`;
        }
        const reg: Registro = {
          etapa,
          resultado: r,
          estado: ESTADOS[Number(await a.mellow.estado())],
          saldoContrato: (await a.token.balanceOf(enderecoMellow)).toString(),
          saldoContratante: (await a.token.balanceOf(a.contratante.address)).toString(),
          saldoPrestador: (await a.token.balanceOf(a.prestador.address)).toString(),
        };
        regs.push(reg);
        console.log(`[${cenario}] ${etapa}: ${r} | ${reg.estado} | contrato ${reg.saldoContrato}`);
      };
      const ateEntregue = async () => {
        await passo("σ1 aceitar", () => a.mellow.connect(a.prestador).aceitar());
        await passo("σ2 financiar", () => a.mellow.connect(a.contratante).financiar());
        await passo("σ3 iniciarExecucao", () => a.mellow.connect(a.prestador).iniciarExecucao());
        await passo("σ4 confirmarEntrega", () => a.mellow.connect(a.prestador).confirmarEntrega([CID_SPEC]));
      };
      const aposJanelas = async () =>
        time.increaseTo((await a.mellow.tauDisp()) + (await a.mellow.deltaT5()) + (await a.mellow.deltaT6()) + 1n);
      return { a, passo, ateEntregue, aposJanelas, enderecoMellow };
    };

    // 1. Prestador bloqueado em ENTREGUE.
    {
      const { a, passo, ateEntregue } = await novo("prestadorBloqueadoEmEntregue");
      await ateEntregue();
      await passo("emissor bloqueia o prestador", () => comoBlacklister.blacklist(a.prestador.address));
      await passo("σ5 aprovarPagamento", () => a.mellow.connect(a.contratante).aprovarPagamento());
      await time.increaseTo((await a.mellow.tauEnt()) + (await a.mellow.deltaTInsp()) + 1n);
      await passo("σ7 acionarWatchdog (Δt4)", () => a.mellow.connect(a.contratante).acionarWatchdog());
      await passo("σ6 abrirDisputa (contratante)", () => a.mellow.connect(a.contratante).abrirDisputa([CID_SPEC]));
      await passo("σ8 executarDecisao(v/2) (principal)", () => a.mellow.connect(a.arbitragem).executarDecisao(a.v / 2n));
      await passo("σ8 executarDecisao(0) (principal)", () => a.mellow.connect(a.arbitragem).executarDecisao(0n));
    }

    // 2. Prestador bloqueado em EM_DISPUTA, sem decisão.
    {
      const { a, passo, ateEntregue, aposJanelas } = await novo("prestadorBloqueadoSemDecisao");
      await ateEntregue();
      await passo("σ6 abrirDisputa (contratante)", () => a.mellow.connect(a.contratante).abrirDisputa([CID_SPEC]));
      await passo("emissor bloqueia o prestador", () => comoBlacklister.blacklist(a.prestador.address));
      await aposJanelas();
      await passo("σ7 acionarWatchdog (divisão igual)", () => a.mellow.connect(a.contratante).acionarWatchdog());
      await time.increase(365 * 24 * 60 * 60);
      await passo("σ7 acionarWatchdog (um ano depois)", () => a.mellow.connect(a.contratante).acionarWatchdog());
      await passo("emissor desbloqueia o prestador", () => comoBlacklister.unBlacklist(a.prestador.address));
      await passo("σ7 acionarWatchdog (divisão igual)", () => a.mellow.connect(a.contratante).acionarWatchdog());
    }

    // 3. O próprio contrato bloqueado.
    {
      const { a, passo, ateEntregue, aposJanelas, enderecoMellow } = await novo("contratoBloqueado");
      await ateEntregue();
      await passo("emissor bloqueia o contrato", () => comoBlacklister.blacklist(enderecoMellow));
      await passo("σ5 aprovarPagamento", () => a.mellow.connect(a.contratante).aprovarPagamento());
      await passo("σ6 abrirDisputa (contratante)", () => a.mellow.connect(a.contratante).abrirDisputa([CID_SPEC]));
      await passo("σ8 executarDecisao(0) (principal)", () => a.mellow.connect(a.arbitragem).executarDecisao(0n));
      await passo("σ8 executarDecisao(v) (principal)", () => a.mellow.connect(a.arbitragem).executarDecisao(a.v));
      await aposJanelas();
      await passo("σ7 acionarWatchdog (divisão igual)", () => a.mellow.connect(a.contratante).acionarWatchdog());
      await passo("emissor desbloqueia o contrato", () => comoBlacklister.unBlacklist(enderecoMellow));
      await passo("σ7 acionarWatchdog (divisão igual)", () => a.mellow.connect(a.contratante).acionarWatchdog());
    }

    // 4. Token pausado.
    {
      const { a, passo, ateEntregue } = await novo("tokenPausado");
      await ateEntregue();
      await passo("emissor pausa o token", () => comoPauser.pause());
      await passo("σ5 aprovarPagamento", () => a.mellow.connect(a.contratante).aprovarPagamento());
      await passo("emissor retoma o token", () => comoPauser.unpause());
      await passo("σ5 aprovarPagamento", () => a.mellow.connect(a.contratante).aprovarPagamento());
    }

    resultado.tokens[rotulo] = {
      endereco,
      blacklister: await blacklister.getAddress(),
      pauser: await pauser.getAddress(),
      cenarios,
    };
  }

  const out = path.join(__dirname, "out", "testeH3Fork.json");
  fs.writeFileSync(out, JSON.stringify(resultado, null, 2));
  console.log(`\nregistro em ${out}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });

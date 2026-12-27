import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import {
  deployMellowProtocolFixture,
  avancarAteEmExecucao,
  avancarAteEntregue,
  avancarAteEmDisputa,
  parametrosPadrao,
  implantar,
  ParametrosP,
} from "./fixtures";

/// Cobre os caminhos de σ6 (abrirDisputa) e σ8 (executarDecisao) —
/// EM_DISPUTA → CONCLUIDO —, as janelas exclusivas dos dois árbitros e a
/// validação do construtor (Seção 1), para completar a cobertura de arestas
/// de δ além do caminho nominal (Fase A do roteiro, meta de cobertura ≥ 95%).
describe("MellowProtocol — resolução de disputa e validação de construtor", function () {
  const Estado = { ACEITO: 1n, EM_DISPUTA: 5n, CONCLUIDO: 6n };

  it("σ6 abrirDisputa(): ENTREGUE → EM_DISPUTA, emite DisputaAberta, registra cids e grava τ_disp", async function () {
    const ctx = await loadFixture(deployMellowProtocolFixture);
    await avancarAteEntregue(ctx);
    const { mellow, contratante } = ctx;

    const cids = ["cid-disputa-1"];
    const tx = await mellow.connect(contratante).abrirDisputa(cids);
    await expect(tx).to.emit(mellow, "DisputaAberta").withArgs(contratante.address, cids);
    const bloco = await ethers.provider.getBlock((await tx.wait())!.blockNumber);

    expect(await mellow.estado()).to.equal(Estado.EM_DISPUTA);
    expect(await mellow.cidsDisputa()).to.deep.equal(cids);
    expect(await mellow.tauDisp()).to.equal(bloco!.timestamp);
  });

  it("σ8 executarDecisao(valor parcial): EM_DISPUTA → CONCLUIDO, divide o saldo entre αp e αc", async function () {
    const ctx = await loadFixture(deployMellowProtocolFixture);
    await avancarAteEntregue(ctx);
    const { mellow, token, contratante, prestador, arbitragem, valorServico } = ctx;
    const mellowAddr = await mellow.getAddress();

    await mellow.connect(contratante).abrirDisputa(["cid-disputa"]);

    const valorAoPrestador = valorServico / 4n;
    const valorAoContratante = valorServico - valorAoPrestador;

    await expect(mellow.connect(arbitragem).executarDecisao(valorAoPrestador))
      .to.emit(mellow, "DisputaResolvida")
      .withArgs(contratante.address, prestador.address, valorAoPrestador);

    expect(await mellow.estado()).to.equal(Estado.CONCLUIDO);
    expect(await token.balanceOf(mellowAddr)).to.equal(0n);
    expect(await token.balanceOf(prestador.address)).to.equal(valorAoPrestador);
    expect(await token.balanceOf(contratante.address)).to.equal(valorAoContratante);
  });

  it("σ8 executarDecisao(0): totalidade do saldo retorna a αc, nada a αp", async function () {
    const ctx = await loadFixture(deployMellowProtocolFixture);
    await avancarAteEntregue(ctx);
    const { mellow, token, contratante, prestador, arbitragem, valorServico } = ctx;

    await mellow.connect(contratante).abrirDisputa(["cid-disputa"]);
    await mellow.connect(arbitragem).executarDecisao(0n);

    expect(await mellow.estado()).to.equal(Estado.CONCLUIDO);
    expect(await token.balanceOf(prestador.address)).to.equal(0n);
    expect(await token.balanceOf(contratante.address)).to.equal(valorServico);
  });

  it("σ8 executarDecisao(valor > v) reverte com ValorInvalido", async function () {
    const ctx = await loadFixture(deployMellowProtocolFixture);
    await avancarAteEntregue(ctx);
    const { mellow, contratante, arbitragem, valorServico } = ctx;

    await mellow.connect(contratante).abrirDisputa(["cid-disputa"]);
    await expect(mellow.connect(arbitragem).executarDecisao(valorServico + 1n)).to.be.revertedWithCustomError(
      mellow,
      "ValorInvalido"
    );
  });

  it("financiar() reverte com DepositoInvalido para token fee-on-transfer (balance delta check — prova S1)", async function () {
    const [contratante, prestador] = await ethers.getSigners();
    const valorServico = ethers.parseUnits("1000", 6);

    const FeeOnTransferERC20 = await ethers.getContractFactory("FeeOnTransferERC20");
    // 1% de taxa: safeTransferFrom credita menos que `v`, disparando a guarda.
    const token = await FeeOnTransferERC20.deploy("Fee USD", "fUSD", 6, 100);
    await token.waitForDeployment();
    await token.mint(contratante.address, valorServico);

    const mellow = await implantar(
      await parametrosPadrao(await token.getAddress(), { v: valorServico, cidSpec: "cid-fee-on-transfer" })
    );

    await token.connect(contratante).approve(await mellow.getAddress(), valorServico);
    await mellow.connect(prestador).aceitar();

    await expect(mellow.connect(contratante).financiar()).to.be.revertedWithCustomError(mellow, "DepositoInvalido");
    expect(await mellow.estado()).to.equal(Estado.ACEITO);
  });

  describe("janelas exclusivas dos árbitros (a partir de τ_disp)", function () {
    async function emDisputa() {
      const ctx = await loadFixture(deployMellowProtocolFixture);
      await avancarAteEmDisputa(ctx);
      const tauDisp = await ctx.mellow.tauDisp();
      const fimPrincipal = tauDisp + BigInt(ctx.deltaT5);
      const fimSubstituto = fimPrincipal + BigInt(ctx.deltaT6);
      return { ...ctx, tauDisp, fimPrincipal, fimSubstituto };
    }

    it("αa decide no último segundo da sua janela (t = τ_disp + Δt5)", async function () {
      const c = await emDisputa();
      await time.setNextBlockTimestamp(c.fimPrincipal);
      await expect(c.mellow.connect(c.arbitragem).executarDecisao(c.valorServico))
        .to.emit(c.mellow, "DisputaResolvida")
        .withArgs(c.contratante.address, c.prestador.address, c.valorServico);
      expect(await c.mellow.estado()).to.equal(Estado.CONCLUIDO);
    });

    it("αa reverte com PrazoExpirado depois de τ_disp + Δt5", async function () {
      const c = await emDisputa();
      await time.setNextBlockTimestamp(c.fimPrincipal + 1n);
      await expect(c.mellow.connect(c.arbitragem).executarDecisao(0n)).to.be.revertedWithCustomError(
        c.mellow,
        "PrazoExpirado"
      );
    });

    it("αa2 reverte com PrazoNaoExpirado durante a janela de αa", async function () {
      const c = await emDisputa();
      await expect(c.mellow.connect(c.arbitragemSubstituta).executarDecisao(0n)).to.be.revertedWithCustomError(
        c.mellow,
        "PrazoNaoExpirado"
      );
      await time.setNextBlockTimestamp(c.fimPrincipal);
      await expect(c.mellow.connect(c.arbitragemSubstituta).executarDecisao(0n)).to.be.revertedWithCustomError(
        c.mellow,
        "PrazoNaoExpirado"
      );
    });

    it("αa2 decide no primeiro segundo da sua janela (t = τ_disp + Δt5 + 1) e reparte exatamente v", async function () {
      const c = await emDisputa();
      const aoPrestador = (c.valorServico * 3n) / 10n;
      await time.setNextBlockTimestamp(c.fimPrincipal + 1n);
      await expect(c.mellow.connect(c.arbitragemSubstituta).executarDecisao(aoPrestador))
        .to.emit(c.mellow, "DisputaResolvida")
        .withArgs(c.contratante.address, c.prestador.address, aoPrestador);

      expect(await c.mellow.estado()).to.equal(Estado.CONCLUIDO);
      expect(await c.token.balanceOf(await c.mellow.getAddress())).to.equal(0n);
      expect(await c.token.balanceOf(c.prestador.address)).to.equal(aoPrestador);
      expect(await c.token.balanceOf(c.contratante.address)).to.equal(c.valorServico - aoPrestador);
      expect(await c.token.balanceOf(c.arbitragemSubstituta.address)).to.equal(0n);
    });

    it("αa2 decide no último segundo da sua janela (t = τ_disp + Δt5 + Δt6)", async function () {
      const c = await emDisputa();
      await time.setNextBlockTimestamp(c.fimSubstituto);
      await expect(c.mellow.connect(c.arbitragemSubstituta).executarDecisao(0n)).to.not.be.reverted;
      expect(await c.mellow.estado()).to.equal(Estado.CONCLUIDO);
    });

    it("αa2 reverte com PrazoExpirado depois de τ_disp + Δt5 + Δt6", async function () {
      const c = await emDisputa();
      await time.setNextBlockTimestamp(c.fimSubstituto + 1n);
      await expect(c.mellow.connect(c.arbitragemSubstituta).executarDecisao(0n)).to.be.revertedWithCustomError(
        c.mellow,
        "PrazoExpirado"
      );
    });

    it("na inexecução, τ_disp é o instante do σ7 por Δt3 e abre a janela de αa", async function () {
      const ctx = await loadFixture(deployMellowProtocolFixture);
      await avancarAteEmExecucao(ctx);
      await time.increaseTo(ctx.tauExec + 1);
      const tx = await ctx.mellow.acionarWatchdog();
      const bloco = await ethers.provider.getBlock((await tx.wait())!.blockNumber);
      expect(await ctx.mellow.tauDisp()).to.equal(bloco!.timestamp);

      await time.setNextBlockTimestamp(bloco!.timestamp + ctx.deltaT5);
      await expect(ctx.mellow.connect(ctx.arbitragem).executarDecisao(0n)).to.not.be.reverted;
      expect(await ctx.token.balanceOf(ctx.contratante.address)).to.equal(ctx.valorServico);
    });
  });

  describe("prazos relativos muito grandes não travam o contrato", function () {
    // As guardas comparam o tempo decorrido desde τ_ent ou τ_disp, sem somar
    // prazos; Δ próximos do máximo de uint256 apenas alongam as janelas.
    const ENORME = ethers.MaxUint256 - 10n;

    async function implantarAte(sobrescrever: Partial<ParametrosP>, ate: "ENTREGUE" | "EM_DISPUTA") {
      const [contratante, prestador, arbitragem, , arbitragemSubstituta] = await ethers.getSigners();
      const token = await (await ethers.getContractFactory("MockERC20")).deploy("Mock USD", "mUSD", 6);
      const p = await parametrosPadrao(await token.getAddress(), sobrescrever);
      const mellow = await implantar(p);
      await token.mint(contratante.address, p.v);
      await token.connect(contratante).approve(await mellow.getAddress(), p.v);
      await mellow.connect(prestador).aceitar();
      await mellow.connect(contratante).financiar();
      await mellow.connect(prestador).iniciarExecucao();
      await mellow.connect(prestador).confirmarEntrega(["cid-entrega"]);
      if (ate === "EM_DISPUTA") await mellow.connect(contratante).abrirDisputa(["cid-disputa"]);
      return { mellow, token, p, contratante, prestador, arbitragem, arbitragemSubstituta };
    }

    it("Δt5 enorme: a janela do principal se estende e o substituto e σ7 revertem com PrazoNaoExpirado", async function () {
      const x = await implantarAte({ deltaT5: ENORME }, "EM_DISPUTA");
      await time.increase(10 * 365 * 24 * 60 * 60);
      await expect(x.mellow.connect(x.arbitragemSubstituta).executarDecisao(0n)).to.be.revertedWithCustomError(
        x.mellow, "PrazoNaoExpirado"
      );
      await expect(x.mellow.acionarWatchdog()).to.be.revertedWithCustomError(x.mellow, "PrazoNaoExpirado");
      await x.mellow.connect(x.arbitragem).executarDecisao(x.p.v / 4n);
      expect(await x.mellow.estado()).to.equal(Estado.CONCLUIDO);
      expect(await x.token.balanceOf(await x.mellow.getAddress())).to.equal(0n);
    });

    it("Δt6 enorme: após Δt5 o substituto decide, e σ7 reverte com PrazoNaoExpirado", async function () {
      const x = await implantarAte({ deltaT6: ethers.MaxUint256 }, "EM_DISPUTA");
      await time.increaseTo((await x.mellow.tauDisp()) + BigInt(x.p.deltaT5) + 1n);
      await expect(x.mellow.connect(x.arbitragem).executarDecisao(0n)).to.be.revertedWithCustomError(x.mellow, "PrazoExpirado");
      await expect(x.mellow.acionarWatchdog()).to.be.revertedWithCustomError(x.mellow, "PrazoNaoExpirado");
      await x.mellow.connect(x.arbitragemSubstituta).executarDecisao(x.p.v);
      expect(await x.token.balanceOf(x.prestador.address)).to.equal(x.p.v);
    });

    it("Δt_insp enorme: σ7 em ENTREGUE reverte com PrazoNaoExpirado, e σ5 e σ6 seguem disponíveis", async function () {
      const x = await implantarAte({ deltaTInsp: ENORME }, "ENTREGUE");
      await time.increase(10 * 365 * 24 * 60 * 60);
      await expect(x.mellow.acionarWatchdog()).to.be.revertedWithCustomError(x.mellow, "PrazoNaoExpirado");
      await x.mellow.connect(x.contratante).aprovarPagamento();
      expect(await x.token.balanceOf(x.prestador.address)).to.equal(x.p.v);
    });
  });

  describe("validação do construtor", function () {
    async function base() {
      const [contratante, prestador, arbitragem, , arbitragemSubstituta] = await ethers.getSigners();
      const token = await (await ethers.getContractFactory("MockERC20")).deploy("Mock USD", "mUSD", 6);
      const fabrica = await ethers.getContractFactory("MellowProtocol");
      return { contratante, prestador, arbitragem, arbitragemSubstituta, token: await token.getAddress(), fabrica };
    }

    type Base = Awaited<ReturnType<typeof base>>;
    const CASOS: { nome: string; erro: string; sobrescrever: (b: Base, agora: number) => Partial<ParametrosP> }[] = [
      { nome: "αc for o endereço zero", erro: "EnderecoInvalido", sobrescrever: () => ({ contratante: ethers.ZeroAddress }) },
      { nome: "αp for o endereço zero", erro: "EnderecoInvalido", sobrescrever: () => ({ prestador: ethers.ZeroAddress }) },
      { nome: "αa for o endereço zero", erro: "EnderecoInvalido", sobrescrever: () => ({ arbitragem: ethers.ZeroAddress }) },
      { nome: "αa2 for o endereço zero", erro: "EnderecoInvalido", sobrescrever: () => ({ arbitragemSubstituta: ethers.ZeroAddress }) },
      { nome: "o token for o endereço zero", erro: "EnderecoInvalido", sobrescrever: () => ({ token: ethers.ZeroAddress }) },
      { nome: "αc = αp", erro: "EnderecoInvalido", sobrescrever: (b) => ({ prestador: b.contratante.address }) },
      { nome: "αa = αc", erro: "ArbitroInvalido", sobrescrever: (b) => ({ arbitragem: b.contratante.address }) },
      { nome: "αa = αp", erro: "ArbitroInvalido", sobrescrever: (b) => ({ arbitragem: b.prestador.address }) },
      { nome: "αa2 = αc", erro: "ArbitroInvalido", sobrescrever: (b) => ({ arbitragemSubstituta: b.contratante.address }) },
      { nome: "αa2 = αp", erro: "ArbitroInvalido", sobrescrever: (b) => ({ arbitragemSubstituta: b.prestador.address }) },
      { nome: "αa2 = αa", erro: "ArbitroInvalido", sobrescrever: (b) => ({ arbitragemSubstituta: b.arbitragem.address }) },
      { nome: "v for zero", erro: "ValorInvalido", sobrescrever: () => ({ v: 0n }) },
      { nome: "τ_aceite ≤ t0", erro: "PrazosInvalidos", sobrescrever: (_b, agora) => ({ tauAceite: agora }) },
      { nome: "τ_aceite ≥ τ_financ", erro: "PrazosInvalidos", sobrescrever: (_b, agora) => ({ tauAceite: agora + 100, tauFinanc: agora + 100 }) },
      { nome: "τ_financ ≥ τ_exec", erro: "PrazosInvalidos", sobrescrever: (_b, agora) => ({ tauAceite: agora + 100, tauFinanc: agora + 200, tauExec: agora + 200 }) },
      { nome: "Δt_insp for zero", erro: "PrazosInvalidos", sobrescrever: () => ({ deltaTInsp: 0 }) },
      { nome: "Δt5 for zero", erro: "PrazosInvalidos", sobrescrever: () => ({ deltaT5: 0 }) },
      { nome: "Δt6 for zero", erro: "PrazosInvalidos", sobrescrever: () => ({ deltaT6: 0 }) },
    ];

    for (const caso of CASOS) {
      it(`reverte com ${caso.erro} se ${caso.nome}`, async function () {
        const b = await base();
        const agora = await time.latest();
        const p = await parametrosPadrao(b.token, caso.sobrescrever(b, agora));
        await expect(implantar(p)).to.be.revertedWithCustomError(b.fabrica, caso.erro);
      });
    }

    it("aceita o P padrão (t0 < τ_aceite < τ_financ < τ_exec, árbitros distintos das partes e entre si)", async function () {
      const b = await base();
      const mellow = await implantar(await parametrosPadrao(b.token));
      expect(await mellow.estado()).to.equal(0n); // CRIADO
      expect(await mellow.arbitragemSubstituta()).to.equal(b.arbitragemSubstituta.address);
    });
  });
});

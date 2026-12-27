import { expect } from "chai";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { deployMellowProtocolFixture, avancarAteEmExecucao, avancarAteEntregue, avancarAteEmDisputa } from "./fixtures";

/// Controle de acesso por ATOR (Fase A, item 3 do roteiro): chamadas por
/// endereços não autorizados para cada σ, inclusive cada árbitro fora da sua
/// janela em EM_DISPUTA. A cobertura sistemática das células (estado, σ) com
/// δ = ∅ — chamadas fora de sequência — está em matrizEstados.test.ts, que
/// cobre as 51 células vazias da matriz de forma exaustiva.
describe("MellowProtocol — controle de acesso por ator", function () {
  describe("chamadas por atores não autorizados", function () {
    it("aceitar() reverte se chamado pelo contratante em vez do prestador", async function () {
      const { mellow, contratante } = await loadFixture(deployMellowProtocolFixture);
      await expect(mellow.connect(contratante).aceitar()).to.be.revertedWithCustomError(mellow, "NaoAutorizado");
    });

    it("aceitar() reverte se chamado por terceiro", async function () {
      const { mellow, outro } = await loadFixture(deployMellowProtocolFixture);
      await expect(mellow.connect(outro).aceitar()).to.be.revertedWithCustomError(mellow, "NaoAutorizado");
    });

    it("financiar() reverte se chamado pelo prestador em vez do contratante", async function () {
      const { mellow, prestador } = await loadFixture(deployMellowProtocolFixture);
      await mellow.connect(prestador).aceitar();
      await expect(mellow.connect(prestador).financiar()).to.be.revertedWithCustomError(mellow, "NaoAutorizado");
    });

    it("iniciarExecucao() reverte se chamado pelo contratante em vez do prestador", async function () {
      const { mellow, prestador, contratante } = await loadFixture(deployMellowProtocolFixture);
      await mellow.connect(prestador).aceitar();
      await mellow.connect(contratante).financiar();
      await expect(mellow.connect(contratante).iniciarExecucao()).to.be.revertedWithCustomError(
        mellow,
        "NaoAutorizado"
      );
    });

    it("confirmarEntrega() reverte se chamado pelo contratante em vez do prestador", async function () {
      const ctx = await loadFixture(deployMellowProtocolFixture);
      await avancarAteEmExecucao(ctx);
      await expect(ctx.mellow.connect(ctx.contratante).confirmarEntrega(["cid"])).to.be.revertedWithCustomError(
        ctx.mellow,
        "NaoAutorizado"
      );
    });

    it("aprovarPagamento() reverte se chamado pelo prestador em vez do contratante", async function () {
      const ctx = await loadFixture(deployMellowProtocolFixture);
      await avancarAteEntregue(ctx);
      await expect(ctx.mellow.connect(ctx.prestador).aprovarPagamento()).to.be.revertedWithCustomError(
        ctx.mellow,
        "NaoAutorizado"
      );
    });

    it("abrirDisputa() reverte se chamado por terceiro (não é αc nem αp)", async function () {
      const ctx = await loadFixture(deployMellowProtocolFixture);
      await avancarAteEntregue(ctx);
      await expect(ctx.mellow.connect(ctx.outro).abrirDisputa(["cid"])).to.be.revertedWithCustomError(
        ctx.mellow,
        "NaoAutorizado"
      );
    });

    it("abrirDisputa() aceita chamada tanto do contratante quanto do prestador", async function () {
      const ctx1 = await loadFixture(deployMellowProtocolFixture);
      await avancarAteEntregue(ctx1);
      await expect(ctx1.mellow.connect(ctx1.contratante).abrirDisputa(["cid"])).to.not.be.reverted;

      const ctx2 = await loadFixture(deployMellowProtocolFixture);
      await avancarAteEntregue(ctx2);
      await expect(ctx2.mellow.connect(ctx2.prestador).abrirDisputa(["cid"])).to.not.be.reverted;
    });

    it("executarDecisao() reverte se chamado por alguém diferente do módulo de arbitragem", async function () {
      const ctx = await loadFixture(deployMellowProtocolFixture);
      await avancarAteEntregue(ctx);
      await ctx.mellow.connect(ctx.contratante).abrirDisputa(["cid"]);

      await expect(ctx.mellow.connect(ctx.contratante).executarDecisao(0n)).to.be.revertedWithCustomError(
        ctx.mellow,
        "NaoAutorizado"
      );
      await expect(ctx.mellow.connect(ctx.prestador).executarDecisao(0n)).to.be.revertedWithCustomError(
        ctx.mellow,
        "NaoAutorizado"
      );
      await expect(ctx.mellow.connect(ctx.outro).executarDecisao(0n)).to.be.revertedWithCustomError(
        ctx.mellow,
        "NaoAutorizado"
      );
    });

    it("executarDecisao() respeita a janela de cada árbitro: αa2 não decide na de αa, nem αa na de αa2", async function () {
      const ctx = await loadFixture(deployMellowProtocolFixture);
      await avancarAteEmDisputa(ctx);
      const fimPrincipal = (await ctx.mellow.tauDisp()) + BigInt(ctx.deltaT5);

      await expect(ctx.mellow.connect(ctx.arbitragemSubstituta).executarDecisao(0n)).to.be.revertedWithCustomError(
        ctx.mellow,
        "PrazoNaoExpirado"
      );
      await time.increaseTo(fimPrincipal + 1n);
      await expect(ctx.mellow.connect(ctx.arbitragem).executarDecisao(0n)).to.be.revertedWithCustomError(
        ctx.mellow,
        "PrazoExpirado"
      );
      await expect(ctx.mellow.connect(ctx.outro).executarDecisao(0n)).to.be.revertedWithCustomError(
        ctx.mellow,
        "NaoAutorizado"
      );
      expect(await ctx.mellow.estado()).to.equal(5n); // EM_DISPUTA
    });

    it("saldo permanece inalterado após qualquer chamada revertida", async function () {
      const { mellow, token, contratante } = await loadFixture(deployMellowProtocolFixture);
      const mellowAddr = await mellow.getAddress();
      const saldoAntes = await token.balanceOf(mellowAddr);

      await expect(mellow.connect(contratante).financiar()).to.be.revertedWithCustomError(
        mellow,
        "EstadoInvalido"
      );

      expect(await token.balanceOf(mellowAddr)).to.equal(saldoAntes);
    });
  });
});

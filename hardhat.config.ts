import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";

/// Blocos de referência do fork: o primeiro bloco anterior a 19/12/2026 04:45:22 UTC em cada rede.
const BLOCOS_FORK: Record<string, number> = {
  polygon: 99_300_000,
  ethereum: 26_662_102,
  arbitrum: 534_675_055,
  optimism: 161_028_372,
  base: 72_325_731,
};

function forkDaRede(rede: string) {
  if (!(rede in BLOCOS_FORK)) throw new Error(`REDE desconhecida: ${rede} (use ${Object.keys(BLOCOS_FORK).join(", ")})`);
  return {
    url: process.env[`${rede.toUpperCase()}_RPC_URL`] ?? "",
    blockNumber: Number(process.env.FORK_BLOCK ?? BLOCOS_FORK[rede]),
  };
}

const config: HardhatUserConfig = {
  solidity: {
    compilers: [
      {
        version: "0.8.20",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
          viaIR: true,
        },
      },
      // Custódia arbitrável do Kleros (contracts/comparadores/kleros), usada só na comparação
      // com trabalhos relacionados. Compilada com a versão que declara e o mesmo otimizador;
      // o solc 0.4 não tem o pipeline viaIR.
      { version: "0.4.24", settings: { optimizer: { enabled: true, runs: 200 } } },
    ],
  },
  networks: {
    // Com FORK=1, a rede local passa a ser uma bifurcação da rede REDE (padrão: polygon) num
    // bloco fixo, executando o código real dos tokens. Os blocos padrão são os de 19/12/2026,
    // cerca de 04:45 UTC, em todas as redes; FORK_BLOCK substitui o padrão. A URL vem de
    // <REDE>_RPC_URL (POLYGON_RPC_URL, ETHEREUM_RPC_URL, ARBITRUM_RPC_URL, OPTIMISM_RPC_URL,
    // BASE_RPC_URL) e precisa dar acesso a estado histórico. Sem FORK=1, a rede local é a de sempre.
    hardhat: process.env.FORK === "1" ? { forking: forkDaRede(process.env.REDE ?? "polygon") } : {},
    // Rede de teste Polygon Amoy (scripts/cicloAmoy.ts). Só é usada com --network amoy;
    // sem as variáveis de ambiente, a configuração fica vazia e não afeta os testes locais.
    amoy: {
      url: process.env.AMOY_RPC_URL ?? "",
      chainId: 80002,
      accounts: [process.env.AMOY_PK_CONTRATANTE, process.env.AMOY_PK_PRESTADOR, process.env.AMOY_PK_ARBITRO].filter(
        (k): k is string => typeof k === "string" && k.length > 0
      ),
    },
  },
  gasReporter: {
    enabled: process.env.REPORT_GAS !== undefined ? process.env.REPORT_GAS !== "false" : true,
    currency: "USD",
    coinmarketcap: process.env.COINMARKETCAP_API_KEY,
    token: "MATIC",
    outputFile: process.env.CI ? "gas-report.txt" : undefined,
    noColors: process.env.CI ? true : false,
  },
  typechain: {
    outDir: "typechain-types",
    target: "ethers-v6",
  },
};

export default config;

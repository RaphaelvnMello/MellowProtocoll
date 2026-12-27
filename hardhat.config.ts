import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      viaIR: true,
    },
  },
  networks: {
    // Com FORK=1, a rede local passa a ser uma bifurcação da Polygon PoS no bloco FORK_BLOCK
    // (padrão: 99 300 000, de 19/12/2026), executando o código real dos tokens. Exige
    // POLYGON_RPC_URL com acesso a estado histórico. Sem FORK=1, a rede local é a de sempre.
    hardhat:
      process.env.FORK === "1"
        ? {
            forking: {
              url: process.env.POLYGON_RPC_URL ?? "",
              blockNumber: Number(process.env.FORK_BLOCK ?? 99_300_000),
            },
          }
        : {},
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
    L1: "polygon",
    outputFile: process.env.CI ? "gas-report.txt" : undefined,
    noColors: process.env.CI ? true : false,
  },
  typechain: {
    outDir: "typechain-types",
    target: "ethers-v6",
  },
};

export default config;

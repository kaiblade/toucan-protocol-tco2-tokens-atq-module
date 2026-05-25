import fetch from "node-fetch";
import { ContractTag, ITagService } from "atq-types";

const SUBGRAPH_URLS: Record<string, { decentralized: string }> = {
  // All endpoints below correspond to the official Toucan Protocol's subgraphs listed here: https://docs.toucan.earth/developers/subgraph
  
  // Base
  "8453": {
    decentralized:
      "https://gateway-arbitrum.network.thegraph.com/api/[api-key]/deployments/id/QmP8tfM9rfExcYLMASxCLLdtqZWHPAzEf6JR3MU6edjmYT",
  },
  // Polygon
  "137": {
    decentralized:
      "https://gateway-arbitrum.network.thegraph.com/api/[api-key]/deployments/id/Qmdgj4ypqdvfDNMKn44Upf59Tq8fpneeqGrJ2Zzi67bgNr",
  },
  // Celo
  "42220": {
    decentralized:
      "https://gateway-arbitrum.network.thegraph.com/api/[api-key]/deployments/id/QmXMRJ9ts2VNmRRLQoRyzbLGsVADsqws8wasaDYzJTGmAn",
  },
};

const PROTOCOL_NETWORKS: Record<string, { network: string }> = {
  "8453": {
    network:
      "Base",
  },
  "137": {
    network:
      "Polygon Mainnet",
  },
  "42220": {
    network:
      "Celo Mainnet",
  }
};

interface TCO2Token {
  id: string;
  name: string;
  symbol: string;
}

interface GraphQLData {
  tco2Tokens: TCO2Token[];
}

interface GraphQLResponse {
  data?: GraphQLData;
  errors?: { message: string }[];
}

// defining headers for query
const headers: Record<string, string> = {
  "Content-Type": "application/json",
  Accept: "application/json",
};

const GET_TCO2TOKENS_QUERY = `
  query GetTCO2Tokens($lastId: Bytes!) {
    tco2Tokens(
      first: 1000,
      orderBy: id,
      orderDirection: asc,
      where: { id_gt: $lastId }
    ) {
      id
      name
      symbol
    }
  }
`;

function isError(e: unknown): e is Error {
  return (
    typeof e === "object" &&
    e !== null &&
    "message" in e &&
    typeof (e as Error).message === "string"
  );
}

const camelCaseToSpaced = (input: string): string => {
  // This regular expression finds all occurrences where a lowercase letter or a number is directly followed by an uppercase letter and inserts a space between them.
  return input.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
};

async function fetchData(
  subgraphUrl: string,
  lastId: string
): Promise<TCO2Token[]> {
  const response = await fetch(subgraphUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: GET_TCO2TOKENS_QUERY,
      variables: { lastId },
    }),
  });

  if (!response.ok) {
    throw new Error(`HTTP error: ${response.status}`);
  }

  const result = (await response.json()) as GraphQLResponse;
  if (result.errors) {
    console.error(`GraphQL query failed with ${result.errors.length} error(s)`);
    throw new Error(
      "GraphQL query failed - check network connectivity and API key"
    );
  }
  if (!result.data || !result.data.tco2Tokens) {
    throw new Error("No TCO2 tokens data found.");
  }
  return result.data.tco2Tokens;
}

function prepareUrl(chainId: string, apiKey: string): string {
  const urls = SUBGRAPH_URLS[chainId];
  if (!urls || isNaN(Number(chainId))) {
    const supportedChainIds = Object.keys(SUBGRAPH_URLS).join(", ");

    throw new Error(
      `Unsupported or invalid Chain ID provided: ${chainId}. Only the following values are accepted: ${supportedChainIds}`
    );
  }
  return urls.decentralized.replace("[api-key]", encodeURIComponent(apiKey));
}

function truncateString(text: string, maxLength: number) {
  if (text.length > maxLength) {
    return text.substring(0, maxLength - 3) + "..."; // Subtract 3 for the ellipsis
  }
  return text;
}

function containsHtmlOrMarkdown(text: string): boolean {
  // Enhanced security validation
  const patterns = [
    /<[^>]+>/, // HTML tags
    /javascript:/i, // JavaScript protocol
    /data:/i, // Data protocol
    /vbscript:/i, // VBScript protocol
    /on\w+\s*=/i, // Event handlers (onclick, onload, etc.)
    /<script/i, // Script tags
    /&\w+;/, // HTML entities
    /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/, // Control characters
  ];

  return patterns.some((pattern) => pattern.test(text));
}

function isValidAddress(address: string): boolean {
  // Ethereum address validation: 42 chars, starts with 0x, hex only
  return /^0x[a-fA-F0-9]{40}$/.test(address);
}

// Local helper function used by returnTags
function transformtco2TokensToTags(
  chainId: string,
  tco2Tokens: TCO2Token[]
): ContractTag[] {
  const validtco2Tokens: TCO2Token[] = [];

  tco2Tokens.forEach((tco2Token) => {
    const tco2TokenNameInvalid =
      containsHtmlOrMarkdown(tco2Token.name) || !tco2Token.name;

    const addressInvalid = !isValidAddress(tco2Token.id);

    const tco2TokenSymbolInvalid =
      containsHtmlOrMarkdown(tco2Token.symbol) || !tco2Token.symbol;

    if (
      tco2TokenNameInvalid ||
      tco2TokenSymbolInvalid ||
      addressInvalid
    ) {
      console.log(
        `TCO2 token rejected due to invalid content. TCO2 token ID: ${tco2Token.id?.substring(
          0,
          10
        )}...`
      );
    } else {
      validtco2Tokens.push(tco2Token);
    }
  });

  return validtco2Tokens.map((tco2Token) => {
    // Public Name Tag must be at most 50 characters; we reserve 11 chars for " TCO2 Token" 
    
    const maxTokenSymbolLength = 39;
    const truncatedTokenSymbol = truncateString(tco2Token.symbol, maxTokenSymbolLength);

    return {
      "Contract Address": `eip155:${chainId}:${tco2Token.id}`,
      "Public Name Tag": `${truncatedTokenSymbol} TCO2 Token`,
      "Project Name": "Toucan Protocol",
      "UI/Website Link": "https://toucan.earth/",
      "Public Note":  `Toucan Protocol's ${tco2Token.name} (Symbol: ${tco2Token.symbol}) TCO2 token on ${PROTOCOL_NETWORKS[chainId].network} network`
    };

  });
  
}

// The main logic for this module
class TagService implements ITagService {
  // Using an arrow function for returnTags
  returnTags = async (
    chainId: string,
    apiKey: string
  ): Promise<ContractTag[]> => {
    // For Bytes-based IDs we must start with a valid minimal value (zero address)
    let lastId: string = "0x0000000000000000000000000000000000000000";
    let allTags: ContractTag[] = [];
    let isMore = true;

    const url = prepareUrl(chainId, apiKey);

    while (isMore) {
      try {
        const tco2Tokens = await fetchData(url, lastId);
        allTags.push(...transformtco2TokensToTags(chainId, tco2Tokens));

        isMore = tco2Tokens.length === 1000;
        if (isMore) {
          lastId = tco2Tokens[tco2Tokens.length - 1].id;
        }
      } catch (error) {
        if (isError(error)) {
          console.error(`An error occurred: ${error.message}`);
          throw new Error(`Failed fetching data: ${error}`); // Propagate a new error with more context
        } else {
          console.error("An unknown error occurred.");
          throw new Error(
            "An unknown error occurred during fetch operation."
          ); // Throw with a generic error message if the error type is unknown
        }
      }
    }
    return allTags;
  };
}

// Creating an instance of TagService
const tagService = new TagService();

// Exporting the returnTags method directly
export const returnTags = tagService.returnTags;

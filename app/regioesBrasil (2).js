// As 5 regiões do Brasil (divisão do IBGE) e as siglas dos estados de cada uma.
import { normalizarTexto } from "./textoSimilar";

export const REGIOES_BR = {
  Norte: ["AC", "AM", "AP", "PA", "RO", "RR", "TO"],
  Nordeste: ["AL", "BA", "CE", "MA", "PB", "PE", "PI", "RN", "SE"],
  "Centro-Oeste": ["DF", "GO", "MS", "MT"],
  Sudeste: ["ES", "MG", "RJ", "SP"],
  Sul: ["PR", "RS", "SC"],
};

export const ORDEM_REGIOES = ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul"];

const NOMES_UF = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais",
  PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
};

const UF_DA_REGIAO = Object.fromEntries(Object.entries(REGIOES_BR).flatMap(([r, l]) => l.map((u) => [u, r])));
const UF_POR_NOME = Object.fromEntries(Object.entries(NOMES_UF).map(([u, n]) => [normalizarTexto(n), u]));

// "SP", "São Paulo", "sao paulo - SP" → "SP"
export function siglaDoEstado(texto) {
  const t = String(texto || "").trim();
  if (!t) return "";
  const up = t.toUpperCase();
  if (UF_DA_REGIAO[up]) return up;
  const n = normalizarTexto(t);
  if (UF_POR_NOME[n]) return UF_POR_NOME[n];
  const sigla = up.match(/\b([A-Z]{2})\b/g)?.find((s) => UF_DA_REGIAO[s]);
  if (sigla) return sigla;
  const achado = Object.keys(UF_POR_NOME).find((nome) => n.startsWith(nome));
  return achado ? UF_POR_NOME[achado] : "";
}

export function regiaoDoEstado(texto) {
  return UF_DA_REGIAO[siglaDoEstado(texto)] || "";
}

export function nomeDaUF(uf) {
  return NOMES_UF[uf] || uf;
}

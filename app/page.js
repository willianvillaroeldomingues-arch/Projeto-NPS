"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { geoPath, geoMercator, geoNaturalEarth1, geoAlbersUsa, geoCentroid, geoArea, geoBounds } from "d3-geo";
import { createClient } from "../../lib/supabase/client";
import { carregarTudo } from "../../lib/carregarTudo";
import { expandirEstado } from "../../lib/ordenadores";
import { normalizarTexto, formatarNomeProprio } from "../../lib/textoSimilar";
import TopoSimples from "../../components/TopoSimples";
import MapaEstado, { baixarRegionaisOficiais, nomeRegional } from "../../components/MapaEstado";
import { REGIOES_BR } from "../../lib/regioesBrasil";

// Mapas: Natural Earth (domínio público), simplificados em /public/mapas
const L = 900;
const A = 620;
// Intensidade (%) da cor principal. O 1º nível já é bem visível, para quem tem
// poucos anciães não se confundir com quem não tem nenhum.
const NIVEIS = [1, 2, 3, 4, 5]; // tons --mapa-1 … --mapa-5 (definidos para cada fundo no CSS)

// Na divisão usada nas escolas do Brasil, o México fica na América do Norte e
// a América Central inclui o istmo (Guatemala ao Panamá) e as ilhas do Caribe.
const AMERICA_CENTRAL = new Set([
  "BLZ", "GTM", "SLV", "HND", "NIC", "CRI", "PAN",
  "ABW", "AIA", "ATG", "BHS", "BLM", "BRB", "CUB", "CUW", "CYM", "DMA", "DOM", "GLP", "GRD", "HTI",
  "JAM", "KNA", "LCA", "MAF", "MSR", "MTQ", "PRI", "SXM", "TCA", "TTO", "VCT", "VGB", "VIR",
]);
function separarAmericaCentral(m) {
  (m?.features || []).forEach((f) => {
    if (AMERICA_CENTRAL.has(f.properties.a3)) f.properties.ct = "Central America";
  });
  return m;
}

const CONTINENTES = [
  { id: "South America", nome: "América do Sul", caixa: [-93, -56, -30, 14] },
  { id: "North America", nome: "América do Norte", caixa: [-170, 12, -50, 80] },
  { id: "Central America", nome: "América Central e Caribe", caixa: [-93, 7, -59, 27.5] },
  { id: "Europe", nome: "Europa", caixa: [-25, 34, 45, 71] },
  { id: "Africa", nome: "África", caixa: [-20, -36, 55, 38] },
  { id: "Asia", nome: "Ásia", caixa: [25, -11, 150, 56] },
  // Passa da linha de 180° para pegar Fiji, Samoa, Tonga, Kiribati, Polinésia…
  { id: "Oceania", nome: "Oceania", caixa: [110, -48, 215, 22] },
];

// Outros jeitos de escrever o país no cadastro
const APELIDOS_PAIS = {
  eua: "USA", usa: "USA", "estados unidos da america": "USA", "united states": "USA", america: "USA",
  inglaterra: "GBR", "reino unido": "GBR", escocia: "GBR", "gra bretanha": "GBR",
  holanda: "NLD", "paises baixos": "NLD", "coreia do sul": "KOR", coreia: "KOR",
  "republica dominicana": "DOM", "republica checa": "CZE", tchequia: "CZE",
  "costa do marfim": "CIV", "guine bissau": "GNB", "guine-bissau": "GNB",
  "timor leste": "TLS", "cabo verde": "CPV", "sao tome e principe": "STP",
};

const cacheJson = new Map();
function baixar(url) {
  if (!cacheJson.has(url)) cacheJson.set(url, fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return cacheJson.get(url);
}

// Chave de comparação: sem acento, sem pontuação e sem apóstrofos de tipos diferentes
function limpar(s) {
  return normalizarTexto(s).replace(/[’'`´.]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

function distancia(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 9;
  const m = a.length;
  const n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}

// Monta o "dicionário" das divisões do país: nomes, nomes alternativos e códigos (ex.: 59 = Nord)
function criarReconhecedor(features) {
  const nomes = new Map();
  const codigos = new Map();
  features.forEach((f, i) => {
    const p = f.properties;
    [p.n, p.en, p.w, p.g, p.p, ...(p.alt || "").split("|")].filter(Boolean).forEach((x) => {
      const k = limpar(x);
      if (k && !nomes.has(k)) nomes.set(k, i);
    });
    if (p.i && /^[0-9a-z]{1,3}$/i.test(p.i)) codigos.set(p.i.toLowerCase(), i);
  });
  const listaNomes = [...nomes.keys()];
  return function reconhecer(texto) {
    if (!texto) return undefined;
    const inteiro = limpar(texto);
    if (nomes.has(inteiro)) return nomes.get(inteiro);
    // 1) código entre parênteses: "Nord (59)"
    const cod = String(texto).match(/\(\s*([0-9a-z]{1,3})\s*\)/i);
    if (cod && codigos.has(cod[1].toLowerCase())) return codigos.get(cod[1].toLowerCase());
    // 2) cada parte de um nome composto: "Marne (51) - Grand-Est"
    const partes = String(texto)
      .split(/\s+-\s+|\/|,|;/)
      .map((x) => limpar(x.replace(/\(.*?\)/g, "")))
      .filter(Boolean);
    for (const pt of partes) if (nomes.has(pt)) return nomes.get(pt);
    // 3) diferença de uma letra (ex.: "Essone" x "Essonne")
    for (const pt of partes) {
      if (pt.length < 5) continue;
      const achado = listaNomes.find((k) => k[0] === pt[0] && distancia(k, pt) <= 1);
      if (achado) return nomes.get(achado);
    }
    return undefined;
  };
}

// Partes principais do país, para o enquadramento: separa cada ilha/pedaço,
// junta os que ficam a menos de 3 graus uns dos outros e fica com o maior grupo.
// Assim territórios distantes (Guiana Francesa, Açores, Canárias, Galápagos…)
// não deixam o mapa minúsculo — eles continuam na lista ao lado.
function faixasLon([x0, x1]) {
  return x0 <= x1 ? [[x0, x1]] : [[x0, 180], [-180, x1]]; // atravessa a linha de 180°
}
function pertos(a, b, folga) {
  if (a.b[0][1] - folga > b.b[1][1] || b.b[0][1] - folga > a.b[1][1]) return false; // latitude
  const fa = faixasLon([a.b[0][0], a.b[1][0]]);
  const fb = faixasLon([b.b[0][0], b.b[1][0]]);
  return fa.some(([a0, a1]) => fb.some(([b0, b1]) => a0 - folga <= b1 && b0 - folga <= a1));
}
// Separa os pedaços do país em grupos próximos (continente, arquipélagos distantes…)
function agruparPartes(features) {
  const pedacos = [];
  features.forEach((f, fi) => {
    const g = f.geometry;
    if (!g) return;
    const polis = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    polis.forEach((coords) => {
      const poly = { type: "Polygon", coordinates: coords };
      pedacos.push({ poly, fi, b: geoBounds(poly), a: geoArea(poly) });
    });
  });
  const grupo = pedacos.map((_, i) => i);
  const raiz = (i) => (grupo[i] === i ? i : (grupo[i] = raiz(grupo[i])));
  for (let i = 0; i < pedacos.length; i++)
    for (let j = i + 1; j < pedacos.length; j++)
      if (raiz(i) !== raiz(j) && pertos(pedacos[i], pedacos[j], 3)) grupo[raiz(i)] = raiz(j);
  const areas = new Map();
  pedacos.forEach((x, i) => areas.set(raiz(i), (areas.get(raiz(i)) || 0) + x.a));
  const ordem = [...areas.entries()].sort((a, b) => b[1] - a[1]);
  return { pedacos, raiz, ordem, total: ordem.reduce((s, [, a]) => s + a, 0) };
}

function partesPrincipais(features) {
  const { pedacos, raiz, ordem } = agruparPartes(features);
  if (pedacos.length === 0) return features;
  const maior = ordem[0][0];
  return [{ type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: pedacos.filter((_, i) => raiz(i) === maior).map((x) => x.poly.coordinates) } }];
}

// Arquipélagos e territórios longe do resto do país (ex.: Canárias, Açores, Galápagos),
// que ganham um quadrinho próprio no canto do mapa. Devolve até 2 grupos de regiões.
function gruposDistantes(features) {
  const { pedacos, raiz, ordem, total } = agruparPartes(features);
  if (ordem.length < 2) return [];
  // Cada região vai para o grupo onde está a maior parte da área dela
  const grupoDaRegiao = new Map();
  const melhor = new Map();
  pedacos.forEach((x, i) => {
    if (x.a > (melhor.get(x.fi) || 0)) {
      melhor.set(x.fi, x.a);
      grupoDaRegiao.set(x.fi, raiz(i));
    }
  });
  return ordem
    .slice(1)
    .filter(([, a]) => a >= total * 0.0015)
    .slice(0, 2)
    .map(([r]) => [...grupoDaRegiao.entries()].filter(([, g]) => g === r).map(([fi]) => fi))
    .filter((l) => l.length > 0);
}

function cor(nivel) {
  return nivel ? `var(--mapa-${nivel})` : "var(--mapa-0)";
}

function caixaGeo([x0, y0, x1, y1]) {
  return { type: "MultiPoint", coordinates: [[x0, y0], [x1, y1], [x0, y1], [x1, y0]] };
}

function contarPor(lista, campo) {
  const m = new Map();
  lista.forEach((a) => {
    const v = (a[campo] || "").trim() || "Não informado";
    m.set(v, (m.get(v) || 0) + 1);
  });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

export default function MapaPage() {
  const supabase = createClient();
  const [dados, setDados] = useState(null);
  const [mundo, setMundo] = useState(null);
  const [regioes, setRegioes] = useState(null); // divisões do país aberto
  const [visao, setVisao] = useState("pais"); // "mundo" | "continente" | "pais"
  const [continente, setContinente] = useState("South America");
  const [paisA3, setPaisA3] = useState("BRA");
  const [situacao, setSituacao] = useState("ativo");
  const [selecionado, setSelecionado] = useState("");
  const [oficial, setOficial] = useState(null); // planilha CCB de cidades por regional
  useEffect(() => {
    baixarRegionaisOficiais().then(setOficial);
  }, []);
  const [modoBR, setModoBR] = useState("estados"); // Brasil: por estados ou por regiões
  const [regiaoBR, setRegiaoBR] = useState(""); // região aberta (ex.: "Sul")
  const [formasRegioes, setFormasRegioes] = useState(null);
  const [estadoBR, setEstadoBR] = useState(null); // { i, sigla, nome } — estado do Brasil aberto
  const [regionalBR, setRegionalBR] = useState(""); // regional aberta dentro do estado

  // Ao trocar de país ou de visão, volta para o mapa do país
  useEffect(() => {
    setEstadoBR(null);
    setRegionalBR("");
  }, [paisA3, visao]);
  const [dica, setDica] = useState(null);

  useEffect(() => {
    carregarTudo(() => supabase.from("anciaos").select("id, status, pais, estado, regional_administrativa, cidade").order("id"))
      .then(setDados)
      .catch(() => setDados([]));
    baixar("/mapas/mundo.json").then((m) => (m ? setMundo(separarAmericaCentral(m)) : setErroMapa(true)));
  }, []);

  const [erroMapa, setErroMapa] = useState(false);

  // Abrir direto pelo endereço: /mapa?pais=BRA&modo=regioes
  useEffect(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      if (p.get("pais")) {
        setPaisA3(p.get("pais").toUpperCase());
        setVisao("pais");
      }
      if (p.get("modo") === "regioes") setModoBR("regioes");
    } catch {}
  }, []);

  // Contorno das 5 regiões do Brasil (só carrega quando precisa)
  useEffect(() => {
    if (paisA3 === "BRA" && modoBR === "regioes" && !formasRegioes) baixar("/mapas/regioes-br.json").then((g) => g && setFormasRegioes(g));
  }, [paisA3, modoBR]);

  // Os mapas dos países ficam agrupados por continente (poucos arquivos);
  // o indice.json diz em qual arquivo está cada país.
  useEffect(() => {
    let ativo = true;
    setRegioes(null);
    setSelecionado("");
    (async () => {
      const idx = await baixar("/mapas/indice.json");
      if (!idx) {
        if (ativo) setErroMapa(true);
        return;
      }
      const arq = idx[paisA3];
      let g = null;
      if (arq === "BRA") g = await baixar("/mapas/BRA.json");
      else if (arq) g = (await baixar(`/mapas/regiao-${arq}.json`))?.paises?.[paisA3] || null;
      if (!ativo) return;
      if (arq && !g) setErroMapa(true);
      setRegioes(g || { features: [] });
    })();
    return () => {
      ativo = false;
    };
  }, [paisA3]);

  // Nome do país no cadastro -> código do mapa
  const paisPorNome = useMemo(() => {
    const m = new Map(Object.entries(APELIDOS_PAIS));
    (mundo?.features || []).forEach((f) => {
      const p = f.properties;
      [p.n, p.en].forEach((x) => x && m.set(normalizarTexto(x), p.a3));
    });
    return m;
  }, [mundo]);

  const nomePais = useMemo(() => {
    const m = new Map();
    (mundo?.features || []).forEach((f) => m.set(f.properties.a3, f.properties.n || f.properties.en));
    return m;
  }, [mundo]);

  const filtrados = useMemo(
    () => (dados || []).filter((a) => !situacao || (a.status || "ativo") === situacao),
    [dados, situacao]
  );

  // Conta por país (cadastro sem país = Brasil)
  const { porPais, semPais } = useMemo(() => {
    const porPais = {};
    let semPais = 0;
    filtrados.forEach((a) => {
      const t = normalizarTexto(a.pais);
      const a3 = !t ? "BRA" : paisPorNome.get(t);
      if (!a3) return (semPais += 1);
      (porPais[a3] = porPais[a3] || []).push(a);
    });
    return { porPais, semPais };
  }, [filtrados, paisPorNome]);

  // Dentro do país aberto: liga o "estado" do cadastro a uma divisão do mapa
  const { porRegiao, semRegiao } = useMemo(() => {
    const porRegiao = {};
    let semRegiao = 0;
    if (!regioes) return { porRegiao, semRegiao };
    const reconhecer = criarReconhecedor(regioes.features);
    (porPais[paisA3] || []).forEach((a) => {
      let i = reconhecer(a.estado);
      if (i === undefined && paisA3 === "BRA") i = reconhecer(expandirEstado(a.estado));
      if (i === undefined) return (semRegiao += 1);
      (porRegiao[i] = porRegiao[i] || []).push(a);
    });
    return { porRegiao, semRegiao };
  }, [regioes, porPais, paisA3]);

  // Planilha do exterior: cidades com casas de oração do país aberto, por divisão do mapa
  const exteriorDoPais = useMemo(() => {
    if (!oficial?.ext || paisA3 === "BRA" || !regioes) return null;
    const a3DaPlanilha = (nome) => {
      const t = String(nome).toUpperCase();
      if (t.includes("REINO UNIDO")) return "GBR";
      if (t.startsWith("GUIANA (INGLESA)")) return "GUY";
      if (t === "IRLANDA") return "IRL";
      return paisPorNome.get(normalizarTexto(String(nome).replace(/\s*\(.*?\)\s*/g, " ")));
    };
    const linhas = Object.entries(oficial.ext)
      .filter(([pais]) => a3DaPlanilha(pais) === paisA3)
      .flatMap(([, l]) => l);
    if (linhas.length === 0) return null;
    const reconhecer = criarReconhecedor(regioes.features);
    const tirarPrefixo = (e) => e.replace(/^(departamento|provincia|província|estado|region|región|regi[aã]o|distrito|county|condado)\s+(de\s+|del\s+)?/i, "");
    const porDivisao = new Map();
    let semDivisao = 0;
    linhas.forEach(([estado, cidade, ra, casas]) => {
      const i = reconhecer(tirarPrefixo(estado)) ?? reconhecer(estado);
      const item = { estado, cidade, ra: nomeRegional(ra), casas };
      if (i === undefined) semDivisao += 1;
      (porDivisao.get(i ?? "sem") || porDivisao.set(i ?? "sem", []).get(i ?? "sem")).push(item);
    });
    const regionais = new Map();
    linhas.forEach(([, , ra, casas]) => {
      const n = nomeRegional(ra);
      const g = regionais.get(n) || { nome: n, cidades: 0, casas: 0 };
      g.cidades += 1;
      g.casas += casas;
      regionais.set(n, g);
    });
    return { porDivisao, semDivisao, total: linhas.length, casas: linhas.reduce((s, l) => s + l[3], 0), regionais: [...regionais.values()].sort((a, b) => b.casas - a.casas) };
  }, [oficial, paisA3, regioes, paisPorNome]);

  // O que desenhar e com qual projeção
  const desenho = useMemo(() => {
    if (visao === "pais" && paisA3 === "BRA" && regioes && regioes.features.length && (modoBR === "regioes" || regiaoBR)) {
      const ufDoIndice = regioes.features.map((f) => f.properties.p);
      const quantos = (ufs) => ufDoIndice.reduce((s, uf, i) => s + (ufs.includes(uf) ? (porRegiao[i] || []).length : 0), 0);
      if (regiaoBR) {
        // Uma região aberta: mostra só os estados dela
        const ufs = REGIOES_BR[regiaoBR] || [];
        const doGrupo = regioes.features.map((f, i) => ({ f, i })).filter((x) => ufs.includes(x.f.properties.p));
        const fc = { type: "FeatureCollection", features: doGrupo.map((x) => x.f) };
        const proj = geoMercator().rotate([-geoCentroid(fc)[0], 0]).fitExtent([[10, 10], [L - 10, A - 10]], fc);
        return {
          proj,
          itens: doGrupo.map(({ f, i }) => ({
            chave: String(i), f, nome: f.properties.n, sigla: f.properties.p, qtd: (porRegiao[i] || []).length, clicavel: true,
          })),
        };
      }
      if (!formasRegioes) return null;
      const fc = { type: "FeatureCollection", features: formasRegioes.features };
      const proj = geoMercator().rotate([-geoCentroid(fc)[0], 0]).fitExtent([[10, 10], [L - 10, A - 10]], fc);
      return {
        proj,
        itens: formasRegioes.features.map((f) => ({
          chave: "R:" + f.properties.regiao,
          regiao: f.properties.regiao,
          f,
          nome: f.properties.regiao,
          qtd: quantos(REGIOES_BR[f.properties.regiao] || []),
          clicavel: true,
        })),
      };
    }
    if (visao === "pais") {
      if (!regioes || regioes.features.length === 0) return null;
      const fc = { type: "FeatureCollection", features: regioes.features };
      let proj;
      const encartes = [];
      const caminhoDaRegiao = new Map();
      if (paisA3 === "USA") proj = geoAlbersUsa().fitExtent([[10, 10], [L - 10, A - 10]], fc);
      else {
        const principal = { type: "FeatureCollection", features: partesPrincipais(regioes.features) };
        const girar = -geoCentroid(principal)[0];
        proj = geoMercator().rotate([girar, 0]).fitExtent([[10, 10], [L - 10, A - 10]], principal);

        const distantes = gruposDistantes(regioes.features);
        if (distantes.length) {
          const w = Math.round(L * 0.27);
          const h = Math.round(A * 0.27);
          // Escolhe o canto com menos país embaixo
          const caixasPrincipal = regioes.features.map((f) => geoPath(proj).bounds(f));
          const sobreposicao = (x, y) =>
            caixasPrincipal.reduce((soma, [[x0, y0], [x1, y1]]) => {
              const dx = Math.min(x + w, x1) - Math.max(x, x0);
              const dy = Math.min(y + h, y1) - Math.max(y, y0);
              return soma + (dx > 0 && dy > 0 && isFinite(dx * dy) ? dx * dy : 0);
            }, 0);
          const cantos = [
            [8, A - h - 8], [L - w - 8, A - h - 8], [8, 8], [L - w - 8, 8],
          ].map(([x, y]) => ({ x, y, livre: sobreposicao(x, y) }));
          cantos.sort((a, b) => a.livre - b.livre);
          let usados = cantos.slice(0, distantes.length);
          // Se nenhum canto está livre, encolhe o país para abrir espaço à esquerda
          if (usados.some((c) => c.livre > w * h * 0.12)) {
            proj = geoMercator().rotate([girar, 0]).fitExtent([[w + 24, 10], [L - 10, A - 10]], principal);
            usados = distantes.map((_, k) => ({ x: 8, y: k === 0 ? A - h - 8 : 8 }));
          }
          distantes.forEach((indices, k) => {
            let { x, y } = usados[k];
            let bw = w;
            let bh = h;
            const grupo = { type: "FeatureCollection", features: indices.map((fi) => regioes.features[fi]) };
            const p = geoMercator()
              .rotate([-geoCentroid(grupo)[0], 0])
              .fitExtent([[x + 10, y + 26], [x + w - 10, y + h - 10]], grupo);
            // Não amplia demais: ilhas pequenas ficam proporcionais ao resto do país
            if (p.scale() > proj.scale() * 1.5) {
              p.scale(proj.scale() * 1.5);
              const [[bx0, by0], [bx1, by1]] = geoPath(p).bounds(grupo);
              // Quadrinho do tamanho das ilhas, encostado no mesmo canto
              bw = Math.min(w, Math.max(130, bx1 - bx0 + 30));
              bh = Math.min(h, Math.max(64, by1 - by0 + 46));
              if (x > L / 2) x += w - bw;
              if (y > A / 2) y += h - bh;
              const [tx, ty] = p.translate();
              p.translate([tx + (x + bw / 2 - (bx0 + bx1) / 2), ty + (y + 8 + bh / 2 - (by0 + by1) / 2)]);
            }
            const cam = geoPath(p);
            indices.forEach((fi) => caminhoDaRegiao.set(fi, cam));
            const nomes = indices.map((fi) => regioes.features[fi].properties.n || regioes.features[fi].properties.en);
            encartes.push({ x, y, w: bw, h: bh, rotulo: nomes.length <= 2 ? nomes.join(" e ") : "" });
          });
        }
      }
      const contagens = regioes.features.map((_, i) => (porRegiao[i] || []).length);
      return {
        proj,
        encartes,
        itens: regioes.features.map((f, i) => ({
          chave: String(i),
          f,
          nome: f.properties.n || f.properties.en,
          sigla: f.properties.p,
          qtd: contagens[i],
          clicavel: true,
          caminho: caminhoDaRegiao.get(i) || null,
        })),
      };
    }
    if (!mundo) return null;
    let proj;
    if (visao === "mundo") {
      proj = geoNaturalEarth1().fitExtent([[6, 6], [L - 6, A - 6]], { type: "Sphere" });
    } else {
      const c = CONTINENTES.find((x) => x.id === continente);
      const meio = (c.caixa[0] + c.caixa[2]) / 2;
      proj = geoMercator().rotate([-meio, 0]).fitExtent([[10, 10], [L - 10, A - 10]], caixaGeo(c.caixa));
    }
    return {
      proj,
      itens: mundo.features
        .filter((f) => f.properties.ct !== "Antarctica" || visao === "mundo")
        .map((f) => ({
          chave: f.properties.a3,
          f,
          nome: f.properties.n || f.properties.en,
          qtd: (porPais[f.properties.a3] || []).length,
          clicavel: visao === "mundo" || f.properties.ct === continente,
        })),
    };
  }, [visao, regioes, mundo, continente, paisA3, porRegiao, porPais, modoBR, regiaoBR, formasRegioes]);

  const maxQtd = useMemo(() => Math.max(1, ...(desenho?.itens || []).filter((i) => i.clicavel).map((i) => i.qtd)), [desenho]);
  // Escala logarítmica: 1, 10, 100, 1.000 ficam em tons diferentes
  // (com escala comum, tudo abaixo de algumas centenas ficaria igual)
  function nivelDe(qtd) {
    if (!qtd) return -1;
    const f = maxQtd <= 1 ? 1 : Math.log(qtd) / Math.log(maxQtd);
    return Math.min(4, Math.floor(f * 4.999));
  }
  function pctDe(qtd) {
    const n = nivelDe(qtd);
    return n < 0 ? 0 : NIVEIS[n];
  }
  // Faixas de quantidade de cada tom, para a legenda
  const faixasLegenda = NIVEIS.map((_, k) => {
    const lo = k === 0 ? 1 : Math.floor(Math.pow(maxQtd, k / 5)) + 1;
    const hi = k === 4 ? maxQtd : Math.floor(Math.pow(maxQtd, (k + 1) / 5));
    return { k, lo, hi };
  }).filter((x) => x.lo <= x.hi);

  const caminho = desenho ? geoPath(desenho.proj) : null;

  function clicar(item) {
    if (!item.clicavel) return;
    if (item.regiao) {
      // Região do Brasil: abre o mapa só com os estados dela
      setRegiaoBR(item.regiao);
      setDica(null);
      return;
    }
    if (visao === "pais" && paisA3 === "BRA" && item.sigla) {
      // Brasil: abre o mapa do estado, com as regionais
      setEstadoBR({ i: item.chave, sigla: item.sigla, nome: item.nome });
      setRegionalBR("");
      setDica(null);
    } else if (visao === "pais") setSelecionado(selecionado === item.chave ? "" : item.chave);
    else {
      setPaisA3(item.chave);
      setVisao("pais");
    }
  }

  // Lista do painel lateral
  const listaSel = visao === "pais" && selecionado !== "" ? porRegiao[selecionado] || [] : [];
  const nomeSel = visao === "pais" && selecionado !== "" ? desenho?.itens[Number(selecionado)]?.nome : "";
  const listaPais = porPais[paisA3] || [];
  const valorBruto = (lista, campo) => contarPor(lista, campo)[0]?.[0] || "";
  const linkGaleria = (lista, extra) => {
    const p = new URLSearchParams();
    if (paisA3 !== "BRA") p.set("pais", valorBruto(lista, "pais"));
    const est = valorBruto(lista, "estado");
    if (lista === listaSel && est && est !== "Não informado") p.set("estado", est);
    Object.entries(extra || {}).forEach(([k, v]) => p.set(k, v));
    if (situacao) p.set("status", situacao);
    return `/?${p.toString()}`;
  };

  const paisesOrdenados = useMemo(
    () => (mundo?.features || []).map((f) => f.properties).filter((p) => p.ct !== "Antarctica").sort((a, b) => (a.n || a.en).localeCompare(b.n || b.en, "pt-BR")),
    [mundo]
  );
  const paisesComDados = paisesOrdenados.filter((p) => porPais[p.a3]?.length);

  const tituloMapa =
    visao === "mundo"
      ? "Mundo"
      : visao === "continente"
      ? CONTINENTES.find((c) => c.id === continente)?.nome
      : paisA3 === "BRA" && regiaoBR
      ? `Região ${regiaoBR}`
      : paisA3 === "BRA" && modoBR === "regioes"
      ? "Brasil — regiões"
      : nomePais.get(paisA3) || paisA3;

  return (
    <div className="page">
      <TopoSimples titulo="Mapa" />
      <div className="painel">
        <div className="barra-filtros">
          <div className="abas">
            <button type="button" className={visao === "mundo" ? "ativa" : ""} onClick={() => setVisao("mundo")}>Mundo</button>
            <button type="button" className={visao === "continente" ? "ativa" : ""} onClick={() => setVisao("continente")}>Continente</button>
            <button type="button" className={visao === "pais" ? "ativa" : ""} onClick={() => setVisao("pais")}>País</button>
          </div>
          {visao === "continente" && (
            <select value={continente} onChange={(e) => setContinente(e.target.value)}>
              {CONTINENTES.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          )}
          {visao === "pais" && (
            <select value={paisA3} onChange={(e) => { setPaisA3(e.target.value); setRegiaoBR(""); }}>
              {paisesComDados.length > 0 && (
                <optgroup label="Países com anciães">
                  {paisesComDados.map((p) => (
                    <option key={"c" + p.a3} value={p.a3}>{p.n || p.en} ({porPais[p.a3].length.toLocaleString("pt-BR")})</option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Todos os países">
                {paisesOrdenados.map((p) => <option key={p.a3} value={p.a3}>{p.n || p.en}</option>)}
              </optgroup>
            </select>
          )}
          {visao === "pais" && paisA3 === "BRA" && !estadoBR && (
            <div className="abas">
              <button type="button" className={modoBR === "estados" && !regiaoBR ? "ativa" : ""} onClick={() => { setModoBR("estados"); setRegiaoBR(""); }}>Estados</button>
              <button type="button" className={modoBR === "regioes" || regiaoBR ? "ativa" : ""} onClick={() => { setModoBR("regioes"); setRegiaoBR(""); }}>Regiões</button>
            </div>
          )}
          <select value={situacao} onChange={(e) => setSituacao(e.target.value)}>
            <option value="ativo">Só ativos</option>
            <option value="">Todas as situações</option>
            <option value="falecido">Falecidos</option>
            <option value="afastado">Afastados</option>
          </select>
          <span className="painel-ajuda" style={{ margin: 0 }}>
            {visao === "pais" ? (paisA3 === "BRA" ? (modoBR === "regioes" && !regiaoBR ? "Clique numa região para ver os estados dela." : "Clique num estado para abrir o mapa dele com as regionais.") : "Clique num estado/província para ver as regionais e cidades.") : "Clique num país para abrir o mapa dele."}
          </span>
        </div>

        {estadoBR && visao === "pais" && paisA3 === "BRA" && dados ? (
          <>
            <div className="trilha-mapa">
              <a href="#" onClick={(e) => { e.preventDefault(); setEstadoBR(null); setRegionalBR(""); setRegiaoBR(""); }}>Brasil</a>
              <span>›</span>
              {regiaoBR && (
                <>
                  <a href="#" onClick={(e) => { e.preventDefault(); setEstadoBR(null); setRegionalBR(""); }}>{regiaoBR}</a>
                  <span>›</span>
                </>
              )}
              {regionalBR ? (
                <a href="#" onClick={(e) => { e.preventDefault(); setRegionalBR(""); }}>{estadoBR.nome}</a>
              ) : (
                <b>{estadoBR.nome}</b>
              )}
              {regionalBR && (
                <>
                  <span>›</span>
                  <b>{regionalBR}</b>
                </>
              )}
            </div>
            <MapaEstado
              uf={estadoBR.sigla}
              nomeEstado={estadoBR.nome}
              registros={porRegiao[estadoBR.i] || []}
              regional={regionalBR}
              onRegional={setRegionalBR}
              situacao={situacao}
            />
          </>
        ) : erroMapa ? (
          <div className="empty-state">
            Não foi possível carregar os arquivos do mapa. Confira se a pasta <code>public/mapas</code> foi enviada ao GitHub
            (10 arquivos).
          </div>
        ) : !dados || !desenho ? (
          <div className="empty-state">{regioes && regioes.features.length === 0 && visao === "pais" ? "Não há mapa com divisões para este país." : "Carregando mapa..."}</div>
        ) : (
          <div className="mapa-layout">
            <div className="grafico-wrap" onMouseLeave={() => setDica(null)}>
              {visao === "pais" && paisA3 === "BRA" && regiaoBR && (
                <div className="trilha-mapa">
                  <a href="#" onClick={(e) => { e.preventDefault(); setRegiaoBR(""); }}>Brasil</a>
                  <span>›</span>
                  <b>Região {regiaoBR}</b>
                </div>
              )}
              <h2 style={{ marginBottom: 6 }}>{tituloMapa}</h2>
              <svg viewBox={`0 0 ${L} ${A}`} width="100%" role="img" aria-label={`Mapa: ${tituloMapa}`} className="mapa-svg">
                <defs>
                  <clipPath id="recorte-mapa"><rect x="0" y="0" width={L} height={A} /></clipPath>
                </defs>
                <g clipPath="url(#recorte-mapa)">
                  {visao === "mundo" && <path d={caminho({ type: "Sphere" })} className="mapa-oceano" />}
                  {(desenho.encartes || []).map((e, k) => (
                    <g key={"enc" + k}>
                      <rect x={e.x} y={e.y} width={e.w} height={e.h} rx="6" className="mapa-encarte" />
                      {e.rotulo && (
                        <text x={e.x + 8} y={e.y + 16} className="mapa-encarte-nome">{e.rotulo}</text>
                      )}
                    </g>
                  ))}
                  {desenho.itens.map((it) => {
                    const pct = it.clicavel ? pctDe(it.qtd) : 0;
                    const cam = it.caminho || caminho;
                    // Ilhas pequenas demais para ver (Kiribati, Tuvalu, Nauru…): ganham um ponto
                    const ponto =
                      visao !== "mundo" && it.clicavel && cam.area(it.f) < 12 ? cam.centroid(it.f) : null;
                    const eventos = {
                      onMouseMove: (e) => {
                        if (!it.clicavel) return setDica(null);
                        const r = e.currentTarget.ownerSVGElement.getBoundingClientRect();
                        setDica({ x: e.clientX - r.left, y: e.clientY - r.top, it });
                      },
                      onClick: () => clicar(it),
                    };
                    return (
                      <Fragment key={it.chave}>
                      {ponto && isFinite(ponto[0]) && (
                        <circle
                          cx={ponto[0]}
                          cy={ponto[1]}
                          r={5}
                          className={`mapa-area mapa-ilha clicavel ${selecionado === it.chave ? "sel" : ""}`}
                          style={{ fill: cor(pct) }}
                          {...eventos}
                        />
                      )}
                      <path
                        d={cam(it.f) || ""}
                        className={`mapa-area ${it.clicavel ? "clicavel" : "apagada"} ${selecionado === it.chave ? "sel" : ""}`}
                        style={{ fill: it.clicavel ? cor(pct) : "var(--bg)" }}
                        {...eventos}
                      />
                      </Fragment>
                    );
                  })}
                  {/* Siglas dos estados (quando o país tem siglas curtas, como o Brasil) */}
                  {visao === "pais" &&
                    desenho.itens.length <= 30 &&
                    desenho.itens.map((it) => {
                      const rotulo = it.regiao || it.sigla;
                      if (!rotulo || (!it.regiao && rotulo.length > 3)) return null;
                      const cam = it.caminho || caminho;
                      const area = cam.area(it.f);
                      if (area < 350) return null;
                      const [x, y] = cam.centroid(it.f);
                      if (!isFinite(x)) return null;
                      return (
                        <text key={"t" + it.chave} x={x} y={y} className="mapa-sigla">
                          {rotulo}
                          {it.qtd > 0 && area > 1500 && (
                            <tspan x={x} dy="13" className="mapa-sigla-qtd">{it.qtd.toLocaleString("pt-BR")}</tspan>
                          )}
                        </text>
                      );
                    })}
                </g>
              </svg>
              {dica && (
                <div className="dica" style={{ left: dica.x + 14, top: dica.y + 10 }}>
                  <b>{dica.it.nome}</b>: {dica.it.qtd.toLocaleString("pt-BR")} {dica.it.qtd === 1 ? "ancião" : "anciães"}
                </div>
              )}
              <div className="mapa-legenda">
                <span style={{ background: "var(--mapa-0)" }} /> nenhum
                {faixasLegenda.map(({ k, lo, hi }) => (
                  <span key={k} className="legenda-faixa">
                    <span style={{ background: cor(NIVEIS[k]) }} />
                    {lo === hi ? lo.toLocaleString("pt-BR") : `${lo.toLocaleString("pt-BR")}–${hi.toLocaleString("pt-BR")}`}
                  </span>
                ))}
              </div>
              {visao === "pais" && semRegiao > 0 && (
                <p className="painel-ajuda" style={{ textAlign: "center", marginTop: 8 }}>
                  {semRegiao.toLocaleString("pt-BR")} cadastrados neste país sem estado/província reconhecido no mapa.
                </p>
              )}
              {visao !== "pais" && semPais > 0 && (
                <p className="painel-ajuda" style={{ textAlign: "center", marginTop: 8 }}>
                  {semPais.toLocaleString("pt-BR")} com país não reconhecido.
                </p>
              )}
            </div>

            <div>
              {visao === "pais" && selecionado !== "" ? (
                <>
                  <h2>{nomeSel} — {listaSel.length.toLocaleString("pt-BR")} {listaSel.length === 1 ? "ancião" : "anciães"}</h2>
                  {listaSel.length > 0 && (
                    <p className="painel-ajuda"><Link href={linkGaleria(listaSel)}>Ver todos na galeria</Link></p>
                  )}
                  <table className="tabela">
                    <thead><tr><th>Regional administrativa</th><th style={{ textAlign: "right" }}>Anciães</th></tr></thead>
                    <tbody>
                      {contarPor(listaSel, "regional_administrativa").map(([r, q]) => (
                        <tr key={r}>
                          <td>{r === "Não informado" ? r : <Link href={linkGaleria(listaSel, { regional_administrativa: r })}>{r}</Link>}</td>
                          <td style={{ textAlign: "right" }}>{q.toLocaleString("pt-BR")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <h2 style={{ marginTop: 18 }}>Cidades com mais anciães</h2>
                  <table className="tabela">
                    <tbody>
                      {contarPor(listaSel, "cidade").slice(0, 15).map(([c, q]) => (
                        <tr key={c}>
                          <td>{c === "Não informado" ? c : <Link href={linkGaleria(listaSel, { cidade: c })}>{c}</Link>}</td>
                          <td style={{ textAlign: "right" }}>{q.toLocaleString("pt-BR")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {exteriorDoPais?.porDivisao.get(Number(selecionado))?.length > 0 && (
                    <>
                      <h2 style={{ marginTop: 18 }}>Cidades com casas de oração</h2>
                      <p className="painel-ajuda" style={{ marginBottom: 4 }}>{oficial.fonte}</p>
                      <table className="tabela">
                        <thead><tr><th>Cidade</th><th>Regional</th><th style={{ textAlign: "right" }}>Casas</th></tr></thead>
                        <tbody>
                          {[...exteriorDoPais.porDivisao.get(Number(selecionado))]
                            .sort((a, b) => b.casas - a.casas || a.cidade.localeCompare(b.cidade))
                            .map((c) => (
                              <tr key={c.cidade + c.ra}>
                                <td>{formatarNomeProprio(c.cidade)}</td>
                                <td>{c.ra}</td>
                                <td style={{ textAlign: "right" }}>{c.casas}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                      {exteriorDoPais.porDivisao.get("sem")?.length > 0 && (
                        <details style={{ marginTop: 10 }}>
                          <summary className="painel-ajuda" style={{ cursor: "pointer" }}>
                            {exteriorDoPais.porDivisao.get("sem").length} cidades com estado/província não identificado no mapa
                          </summary>
                          <table className="tabela">
                            <thead><tr><th>Cidade</th><th>Estado (como na planilha)</th><th>Regional</th><th style={{ textAlign: "right" }}>Casas</th></tr></thead>
                            <tbody>
                              {exteriorDoPais.porDivisao.get("sem").map((c) => (
                                <tr key={c.cidade + c.estado}>
                                  <td>{formatarNomeProprio(c.cidade)}</td>
                                  <td>{c.estado}</td>
                                  <td>{c.ra}</td>
                                  <td style={{ textAlign: "right" }}>{c.casas}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </details>
                      )}
                    </>
                  )}
                </>
              ) : visao === "pais" ? (
                <>
                  <h2>{tituloMapa} — {listaPais.length.toLocaleString("pt-BR")} {listaPais.length === 1 ? "ancião" : "anciães"}</h2>
                  <table className="tabela">
                    <thead><tr><th>Estado / província</th><th style={{ textAlign: "right" }}>Anciães</th></tr></thead>
                    <tbody>
                      {desenho.itens
                        .filter((it) => it.qtd > 0)
                        .sort((a, b) => b.qtd - a.qtd)
                        .slice(0, 30)
                        .map((it) => (
                          <tr key={it.chave}>
                            <td><a href="#" onClick={(e) => { e.preventDefault(); clicar(it); }}>{it.nome}</a></td>
                            <td style={{ textAlign: "right" }}>{it.qtd.toLocaleString("pt-BR")}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  {listaPais.length === 0 && <p className="painel-ajuda">Nenhum ancião cadastrado neste país.</p>}
                  {exteriorDoPais && (
                    <>
                      <h2 style={{ marginTop: 18 }}>Regionais (Relatório CCB)</h2>
                      <p className="painel-ajuda" style={{ marginBottom: 4 }}>
                        {exteriorDoPais.total.toLocaleString("pt-BR")} cidades · {exteriorDoPais.casas.toLocaleString("pt-BR")} casas de oração. Clique num
                        estado/província no mapa para ver as cidades.
                      </p>
                      <table className="tabela">
                        <thead><tr><th>Regional</th><th style={{ textAlign: "right" }}>Cidades</th><th style={{ textAlign: "right" }}>Casas</th></tr></thead>
                        <tbody>
                          {exteriorDoPais.regionais.map((r) => (
                            <tr key={r.nome}>
                              <td>{r.nome}</td>
                              <td style={{ textAlign: "right" }}>{r.cidades}</td>
                              <td style={{ textAlign: "right" }}>{r.casas.toLocaleString("pt-BR")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                </>
              ) : (
                <>
                  <h2>Países {visao === "continente" ? `da ${tituloMapa}` : ""} com anciães</h2>
                  <table className="tabela">
                    <tbody>
                      {desenho.itens
                        .filter((it) => it.clicavel && it.qtd > 0)
                        .sort((a, b) => b.qtd - a.qtd)
                        .map((it) => (
                          <tr key={it.chave}>
                            <td><a href="#" onClick={(e) => { e.preventDefault(); clicar(it); }}>{it.nome}</a></td>
                            <td style={{ textAlign: "right" }}>{it.qtd.toLocaleString("pt-BR")}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      <p className="painel-ajuda" style={{ fontSize: "0.78rem" }}>Mapas: Natural Earth (domínio público).</p>
    </div>
  );
}

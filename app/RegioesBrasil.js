"use client";

// Métricas por região do Brasil (Norte, Nordeste, Centro-Oeste, Sudeste, Sul),
// com os estados de cada uma. Usa os cadastros e a planilha oficial de casas de oração.
import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "../lib/supabase/client";
import { carregarTudo } from "../lib/carregarTudo";
import { calcularTempo, formatarData } from "../lib/tempo";
import { normalizarTexto, formatarNomeProprio as fn } from "../lib/textoSimilar";
import { REGIOES_BR, ORDEM_REGIOES, siglaDoEstado, nomeDaUF } from "../lib/regioesBrasil";

const COLUNAS = [
  { campo: "nome", rotulo: "Região" },
  { campo: "anciaos", rotulo: "Anciães" },
  { campo: "ativos", rotulo: "Ativos" },
  { campo: "falecidos", rotulo: "Falecidos" },
  { campo: "afastados", rotulo: "Afastados" },
  { campo: "regionais", rotulo: "Regionais" },
  { campo: "casas", rotulo: "Casas de oração" },
  { campo: "casasPorAtivo", rotulo: "Casas por ancião ativo" },
  { campo: "tempoMedio", rotulo: "Tempo médio (ativos)" },
];

function vazio(nome) {
  return { nome, anciaos: 0, ativos: 0, falecidos: 0, afastados: 0, regionaisSet: new Set(), casas: 0, cidades: 0, somaTempo: 0, nTempo: 0, maisAntigo: null, ultimos10: 0 };
}

function fechar(g) {
  return {
    ...g,
    regionais: g.regionaisSet.size,
    tempoMedio: g.nTempo ? g.somaTempo / g.nTempo : null,
    casasPorAtivo: g.ativos ? g.casas / g.ativos : null,
  };
}

export default function RegioesBrasil() {
  const supabase = createClient();
  const [anciaos, setAnciaos] = useState(null);
  const [planilha, setPlanilha] = useState(null);
  const [ordem, setOrdem] = useState({ campo: "anciaos", desc: true });
  const [abertas, setAbertas] = useState(new Set());

  useEffect(() => {
    carregarTudo(() =>
      supabase.from("anciaos").select("id, nome, regional_administrativa, status, data_ordenacao, data_falecimento, estado, pais").order("id")
    )
      .then(setAnciaos)
      .catch(() => setAnciaos([]));
    fetch("/mapas/regionais-ccb.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setPlanilha)
      .catch(() => setPlanilha(null));
  }, []);

  const dados = useMemo(() => {
    if (!anciaos) return null;
    const ehBrasil = (a) => !normalizarTexto(a.pais) || ["brasil", "brazil"].includes(normalizarTexto(a.pais));
    const regioes = new Map(ORDEM_REGIOES.map((r) => [r, vazio(r)]));
    const estados = new Map(); // UF -> grupo
    const regionalDaUF = new Map();
    let semEstado = 0;
    const anoAtual = new Date().getFullYear();

    anciaos.filter(ehBrasil).forEach((a) => {
      const uf = siglaDoEstado(a.estado);
      const reg = Object.keys(REGIOES_BR).find((r) => REGIOES_BR[r].includes(uf));
      if (!reg) {
        semEstado++;
        return;
      }
      if (!estados.has(uf)) estados.set(uf, vazio(nomeDaUF(uf)));
      [regioes.get(reg), estados.get(uf)].forEach((g) => {
        g.anciaos++;
        if (a.status === "ativo" || !a.status) g.ativos++;
        else if (a.status === "falecido") g.falecidos++;
        else if (a.status === "afastado" || a.status === "renunciou") g.afastados++;
        if (a.regional_administrativa) g.regionaisSet.add(normalizarTexto(a.regional_administrativa));
        if ((a.status === "ativo" || !a.status) && a.data_ordenacao) {
          const t = calcularTempo(a.data_ordenacao, null, "ativo");
          if (typeof t === "number") {
            g.somaTempo += t;
            g.nTempo++;
            if (!g.maisAntigo || a.data_ordenacao < g.maisAntigo.data_ordenacao) g.maisAntigo = a;
          }
        }
        const ano = Number(String(a.data_ordenacao || "").slice(0, 4));
        if (ano && ano > anoAtual - 10) g.ultimos10++;
      });
    });

    // Casas de oração pela planilha oficial (por estado)
    Object.entries(planilha?.br || {}).forEach(([uf, linhas]) => {
      const reg = Object.keys(REGIOES_BR).find((r) => REGIOES_BR[r].includes(uf));
      if (!reg) return;
      if (!estados.has(uf)) estados.set(uf, vazio(nomeDaUF(uf)));
      linhas.forEach(([, , ra, casas]) => {
        [regioes.get(reg), estados.get(uf)].forEach((g) => {
          g.casas += Number(casas) || 0;
          g.cidades++;
          if (ra) g.regionaisSet.add(normalizarTexto(String(ra).split(" - ")[0]));
        });
      });
    });

    const linhasRegiao = [...regioes.values()].map(fechar);
    const estadosPorRegiao = Object.fromEntries(
      ORDEM_REGIOES.map((r) => [r, REGIOES_BR[r].filter((uf) => estados.has(uf)).map((uf) => ({ uf, ...fechar(estados.get(uf)) }))])
    );
    const total = fechar(
      linhasRegiao.reduce((t, g) => {
        ["anciaos", "ativos", "falecidos", "afastados", "casas", "cidades", "somaTempo", "nTempo", "ultimos10"].forEach((k) => (t[k] += g[k]));
        g.regionaisSet.forEach((x) => t.regionaisSet.add(x));
        if (g.maisAntigo && (!t.maisAntigo || g.maisAntigo.data_ordenacao < t.maisAntigo.data_ordenacao)) t.maisAntigo = g.maisAntigo;
        return t;
      }, vazio("Brasil"))
    );
    return { linhasRegiao, estadosPorRegiao, total, semEstado };
  }, [anciaos, planilha]);

  const ordenar = (lista) => {
    const { campo, desc } = ordem;
    return [...lista].sort((a, b) => {
      const va = a[campo];
      const vb = b[campo];
      if (campo === "nome") return desc ? String(vb).localeCompare(String(va), "pt-BR") : String(va).localeCompare(String(vb), "pt-BR");
      return (desc ? -1 : 1) * ((va ?? -1) - (vb ?? -1));
    });
  };

  if (!dados) return <div className="empty-state">Carregando...</div>;
  const { linhasRegiao, estadosPorRegiao, total, semEstado } = dados;
  const maxAnc = Math.max(1, ...linhasRegiao.map((r) => r.anciaos));
  const fmt = (n, casas = 0) => (n === null || n === undefined ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: casas, minimumFractionDigits: casas }));
  const celulas = (g) => [
    fmt(g.anciaos),
    fmt(g.ativos),
    fmt(g.falecidos),
    fmt(g.afastados),
    fmt(g.regionais),
    fmt(g.casas),
    g.casasPorAtivo === null ? "—" : fmt(g.casasPorAtivo, 1),
    g.tempoMedio === null ? "—" : `${fmt(g.tempoMedio, 1)} anos`,
  ];
  const linkGaleria = (ufs, extra = "") => `/?estado=${encodeURIComponent(ufs[0])}${extra}`;

  return (
    <>
      <section className="painel">
        <h2>Regiões do Brasil</h2>
        <p className="painel-ajuda">
          Cadastros do catálogo somados pela região do estado. As casas de oração e as regionais vêm da planilha oficial da
          CCB. Clique no ▸ para ver os estados de cada região e no nome da coluna para ordenar.
        </p>
        <div className="barras-regioes">
          {ORDEM_REGIOES.map((r) => {
            const g = linhasRegiao.find((x) => x.nome === r);
            return (
              <div key={r} className="barra-regiao">
                <span className="barra-regiao-nome">{r}</span>
                <span className="barra-regiao-trilho">
                  <span style={{ width: `${(g.anciaos / maxAnc) * 100}%` }} />
                </span>
                <span className="barra-regiao-valor">
                  {fmt(g.anciaos)} <span className="texto-fraco">({total.anciaos ? fmt((g.anciaos / total.anciaos) * 100, 1) : 0}%)</span>
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="painel">
        <div className="ordenadores-table-wrap">
          <table className="ordenadores-table tabela-regioes">
            <thead>
              <tr>
                {COLUNAS.map((c) => (
                  <th
                    key={c.campo}
                    className="ordenavel"
                    onClick={() => setOrdem((o) => ({ campo: c.campo, desc: o.campo === c.campo ? !o.desc : c.campo !== "nome" }))}
                  >
                    {c.rotulo} {ordem.campo === c.campo ? (ordem.desc ? "▼" : "▲") : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ordenar(linhasRegiao).map((g) => {
                const aberta = abertas.has(g.nome);
                return (
                  <Fragment key={g.nome}>
                    <tr className="linha-regiao">
                      <td>
                        <button
                          type="button"
                          className="btn-link"
                          onClick={() =>
                            setAbertas((s) => {
                              const n = new Set(s);
                              n.has(g.nome) ? n.delete(g.nome) : n.add(g.nome);
                              return n;
                            })
                          }
                        >
                          {aberta ? "▾" : "▸"} {g.nome}
                        </button>
                        {g.maisAntigo && (
                          <div className="texto-fraco">
                            Ativo mais antigo: <Link href={`/anciao/${g.maisAntigo.id}`}>{fn(g.maisAntigo.nome)}</Link> (
                            {formatarData(g.maisAntigo.data_ordenacao)})
                          </div>
                        )}
                      </td>
                      {celulas(g).map((v, i) => (
                        <td key={i}>{v}</td>
                      ))}
                    </tr>
                    {aberta &&
                      ordenar(estadosPorRegiao[g.nome]).map((e) => (
                        <tr key={e.uf} className="linha-estado">
                          <td>
                            <Link href={linkGaleria([e.uf])}>{e.nome}</Link>
                            {e.maisAntigo && (
                              <div className="texto-fraco">
                                Mais antigo: <Link href={`/anciao/${e.maisAntigo.id}`}>{fn(e.maisAntigo.nome)}</Link>
                              </div>
                            )}
                          </td>
                          {celulas(e).map((v, i) => (
                            <td key={i}>{v}</td>
                          ))}
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
              <tr className="linha-total">
                <td><b>Brasil</b></td>
                {celulas(total).map((v, i) => (
                  <td key={i}><b>{v}</b></td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        {semEstado > 0 && (
          <p className="texto-fraco">
            {fmt(semEstado)} cadastros do Brasil estão sem estado reconhecido e ficaram fora da conta (veja em Campos em branco).
          </p>
        )}
        <p className="texto-fraco">
          Mapa das regiões: <Link href="/mapa?pais=BRA&modo=regioes">abrir no Mapa</Link>.
        </p>
      </section>
    </>
  );
}

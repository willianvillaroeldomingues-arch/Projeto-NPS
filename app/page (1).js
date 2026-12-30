"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "../../lib/supabase/client";
import { carregarTudo } from "../../lib/carregarTudo";
import { calcularTempo } from "../../lib/tempo";
import TopoSimples from "../../components/TopoSimples";
import { normalizarTexto, formatarNomeProprio } from "../../lib/textoSimilar";
import { useIndiceOrdenadores } from "../../lib/useIndiceOrdenadores";
import { STATUS_LABELS } from "../../lib/status";
import RegioesBrasil from "../../components/RegioesBrasil";

// 3 cores conferidas para daltonismo (cada regional sempre com a mesma cor)
const CORES = ["var(--serie-1)", "var(--serie-2)", "var(--serie-3)"];
const L = 900;
const A = 260;
const M = { esq: 40, dir: 10, topo: 12, base: 26 };

function media(lista) {
  return lista.length ? lista.reduce((s, x) => s + x, 0) / lista.length : null;
}

function indicadores(lista) {
  const ativos = lista.filter((a) => (a.status || "ativo") === "ativo");
  const tempos = lista
    .map((a) => calcularTempo(a.data_ordenacao, a.data_falecimento, a.status))
    .filter((t) => typeof t === "number");
  const temposAtivos = ativos.map((a) => calcularTempo(a.data_ordenacao, null, "ativo")).filter((t) => typeof t === "number");
  const anos = lista.map((a) => (a.data_ordenacao || "").slice(0, 4)).filter(Boolean).sort();
  return {
    total: lista.length,
    ativos: ativos.length,
    falecidos: lista.filter((a) => a.status === "falecido").length,
    afastados: lista.filter((a) => ["afastado", "renunciou"].includes(a.status)).length,
    comFoto: lista.filter((a) => a.foto_url).length,
    tempoMedio: media(tempos),
    tempoMedioAtivos: media(temposAtivos),
    primeiro: anos[0] || "",
  };
}

function Comparar() {
  const supabase = createClient();
  const [dados, setDados] = useState(null);
  const [escolhidas, setEscolhidas] = useState(["", "", ""]);
  const [dica, setDica] = useState(null);

  useEffect(() => {
    carregarTudo(() =>
      supabase.from("anciaos").select("id, regional_administrativa, status, data_ordenacao, data_falecimento, foto_url").order("id")
    )
      .then((l) => {
        setDados(l);
        // Começa com as 2 maiores regionais
        const cont = new Map();
        l.forEach((a) => {
          const r = (a.regional_administrativa || "").trim();
          if (r) cont.set(r, (cont.get(r) || 0) + 1);
        });
        const top = [...cont.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
        setEscolhidas([top[0] || "", top[1] || "", ""]);
      })
      .catch(() => setDados([]));
  }, []);

  const regionais = useMemo(
    () => Array.from(new Set((dados || []).map((a) => (a.regional_administrativa || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [dados]
  );

  const series = useMemo(() => {
    if (!dados) return [];
    return escolhidas
      .map((nome, i) => ({ nome, i }))
      .filter((s) => s.nome)
      .map((s) => {
        const lista = dados.filter((a) => (a.regional_administrativa || "").trim() === s.nome);
        return { ...s, cor: CORES[s.i], lista, ind: indicadores(lista) };
      });
  }, [dados, escolhidas]);

  // Ordenações por década, para cada regional escolhida
  const decadas = useMemo(() => {
    const ds = new Set();
    series.forEach((s) => s.lista.forEach((a) => a.data_ordenacao && ds.add(Math.floor(parseInt(a.data_ordenacao.slice(0, 4), 10) / 10) * 10)));
    if (ds.size === 0) return [];
    const min = Math.min(...ds);
    const max = Math.max(...ds);
    const r = [];
    for (let d = min; d <= max; d += 10) r.push(d);
    return r;
  }, [series]);

  const contagem = useMemo(() => {
    const m = {};
    series.forEach((s) => {
      m[s.i] = {};
      s.lista.forEach((a) => {
        if (!a.data_ordenacao) return;
        const d = Math.floor(parseInt(a.data_ordenacao.slice(0, 4), 10) / 10) * 10;
        m[s.i][d] = (m[s.i][d] || 0) + 1;
      });
    });
    return m;
  }, [series]);

  const max = Math.max(1, ...series.flatMap((s) => decadas.map((d) => contagem[s.i]?.[d] || 0)));
  const passo = max <= 5 ? 1 : Math.pow(10, Math.floor(Math.log10(max))) * ([1, 2, 5, 10].find((m) => max / (m * Math.pow(10, Math.floor(Math.log10(max)))) <= 5) || 10);
  const topo = Math.ceil(max / passo) * passo;
  const marcas = [];
  for (let v = 0; v <= topo; v += passo) marcas.push(v);
  const largGrupo = (L - M.esq - M.dir) / Math.max(1, decadas.length);
  const largBarra = Math.max(3, (largGrupo - 8) / Math.max(1, series.length) - 2);
  const altUtil = A - M.topo - M.base;
  const y = (v) => M.topo + altUtil - (v / topo) * altUtil;

  const fmt = (v, casas = 0) => (v === null || v === undefined ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: casas }));
  const linhasTabela = [
    ["Total de anciães", (s) => fmt(s.ind.total)],
    ["Ativos", (s) => fmt(s.ind.ativos)],
    ["Falecidos", (s) => fmt(s.ind.falecidos)],
    ["Afastados / renunciaram", (s) => fmt(s.ind.afastados)],
    ["Com foto", (s) => `${fmt(s.ind.comFoto)} (${s.ind.total ? Math.round((s.ind.comFoto / s.ind.total) * 100) : 0}%)`],
    ["Tempo médio de ministério", (s) => (s.ind.tempoMedio === null ? "—" : `${fmt(s.ind.tempoMedio, 1)} anos`)],
    ["Tempo médio dos ativos", (s) => (s.ind.tempoMedioAtivos === null ? "—" : `${fmt(s.ind.tempoMedioAtivos, 1)} anos`)],
    ["Primeira ordenação registrada", (s) => s.ind.primeiro || "—"],
  ];

  return (
    <div>
      <div className="painel">
        <div className="barra-filtros">
          {escolhidas.map((v, i) => (
            <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="marca-serie" style={{ background: CORES[i] }} />
              <select value={v} onChange={(e) => setEscolhidas((x) => x.map((y2, j) => (j === i ? e.target.value : y2)))}>
                <option value="">{i === 2 ? "(terceira regional — opcional)" : "(escolha a regional)"}</option>
                {regionais.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </span>
          ))}
        </div>
        {!dados ? (
          <div className="empty-state">Carregando...</div>
        ) : series.length === 0 ? (
          <div className="empty-state">Escolha pelo menos uma regional.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="tabela">
              <thead>
                <tr>
                  <th></th>
                  {series.map((s) => (
                    <th key={s.i}>
                      <span className="marca-serie" style={{ background: s.cor }} />{" "}
                      <Link href={`/?regional_administrativa=${encodeURIComponent(s.nome)}`}>{s.nome}</Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhasTabela.map(([rot, f]) => (
                  <tr key={rot}>
                    <td><b>{rot}</b></td>
                    {series.map((s) => <td key={s.i}>{f(s)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {series.length > 0 && decadas.length > 0 && (
        <div className="painel">
          <h2>Ordenações por década</h2>
          <div className="legenda-series">
            {series.map((s) => (
              <span key={s.i}><span className="marca-serie" style={{ background: s.cor }} /> {s.nome}</span>
            ))}
          </div>
          <div className="grafico-wrap" onMouseLeave={() => setDica(null)}>
            <svg viewBox={`0 0 ${L} ${A}`} width="100%" role="img" aria-label="Ordenações por década em cada regional">
              <g className="grafico-eixo">
                {marcas.map((m) => (
                  <g key={m}>
                    <line x1={M.esq} x2={L - M.dir} y1={y(m)} y2={y(m)} />
                    <text x={M.esq - 6} y={y(m) + 4} textAnchor="end">{m.toLocaleString("pt-BR")}</text>
                  </g>
                ))}
                {decadas.map((d, k) => (
                  <text key={d} x={M.esq + k * largGrupo + largGrupo / 2} y={A - 8} textAnchor="middle">{d}s</text>
                ))}
              </g>
              {decadas.map((d, k) =>
                series.map((s, j) => {
                  const v = contagem[s.i]?.[d] || 0;
                  const x0 = M.esq + k * largGrupo + 4 + j * (largBarra + 2);
                  const h = y(0) - y(v);
                  const r = Math.min(4, largBarra / 2, h);
                  return (
                    <g key={d + "-" + s.i}>
                      {h > 0 && (
                        <path
                          d={`M${x0},${y(0)} V${y(v) + r} Q${x0},${y(v)} ${x0 + r},${y(v)} H${x0 + largBarra - r} Q${x0 + largBarra},${y(v)} ${x0 + largBarra},${y(v) + r} V${y(0)} Z`}
                          style={{ fill: s.cor }}
                        />
                      )}
                      <rect
                        x={x0 - 1}
                        y={M.topo}
                        width={largBarra + 2}
                        height={altUtil}
                        fill="transparent"
                        onMouseMove={() => setDica({ x: x0 + largBarra / 2, texto: `${s.nome}, ${d}s: ${v.toLocaleString("pt-BR")} ${v === 1 ? "ordenação" : "ordenações"}` })}
                      />
                    </g>
                  );
                })
              )}
            </svg>
            {dica && (
              <div className="dica" style={{ left: `${(dica.x / L) * 100}%`, top: 0, transform: "translateX(-50%)" }}>{dica.texto}</div>
            )}
          </div>
          <details style={{ marginTop: 10 }}>
            <summary className="painel-ajuda" style={{ cursor: "pointer" }}>Ver os números em tabela</summary>
            <table className="tabela">
              <thead><tr><th>Década</th>{series.map((s) => <th key={s.i}>{s.nome}</th>)}</tr></thead>
              <tbody>
                {decadas.map((d) => (
                  <tr key={d}><td>{d}s</td>{series.map((s) => <td key={s.i}>{contagem[s.i]?.[d] || 0}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      )}
    </div>
  );
}


// ======================= RANKINGS =======================
// Nome da regional para comparar cadastros com a planilha:
// "SOROCABA - SP" / "Sorocaba" / "SAN ALBERTO (PARAGUAI)" -> "sorocaba" / "san alberto"
function chaveRegional(nome) {
  const primeira = String(nome || "").split(" / ")[0];
  return normalizarTexto(primeira.replace(/\s*\(.*?\)\s*$/, "").replace(/\s*-\s*[A-Za-z]{2}$/, "")).trim();
}
function nomeBonito(nome) {
  const primeira = String(nome || "").split(" / ")[0].trim();
  const m = primeira.match(/^(.*?)\s*-\s*([A-Z]{2})$/);
  return formatarNomeProprio((m ? m[1] : primeira).replace(/\s*\(.*?\)\s*$/, ""));
}

const fmtAnos = (t) => (typeof t === "number" ? `${t} ${t === 1 ? "ano" : "anos"}` : "—");
const fmtData = (d) => (d ? d.split("-").reverse().join("/") : "—");

function Rankings() {
  const supabase = createClient();
  const indice = useIndiceOrdenadores();
  const [anciaos, setAnciaos] = useState(null);
  const [planilha, setPlanilha] = useState(null);
  const [ambito, setAmbito] = useState("todos"); // todos | brasil | exterior
  const [ordemReg, setOrdemReg] = useState({ campo: "anciaos", desc: true });
  const [ordemAnc, setOrdemAnc] = useState("antigos"); // antigos | tempo | ordenacoes
  const [situacaoAnc, setSituacaoAnc] = useState("ativo"); // ativo | todos | falecido
  const [regionalAnc, setRegionalAnc] = useState("");
  const [qtdMostrar, setQtdMostrar] = useState(50);
  const [porRegional, setPorRegional] = useState(0); // quantos anciães mostrar dentro de cada regional (0 = nenhum)
  const [abertas, setAbertas] = useState(new Set()); // regionais abertas uma a uma
  const [incluirFalecidosReg, setIncluirFalecidosReg] = useState(false);

  useEffect(() => {
    carregarTudo(() =>
      supabase.from("anciaos").select("id, nome, regional_administrativa, status, data_ordenacao, data_falecimento, estado, pais, cidade").order("id")
    )
      .then(setAnciaos)
      .catch(() => setAnciaos([]));
    fetch("/mapas/regionais-ccb.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setPlanilha)
      .catch(() => setPlanilha(null));
  }, []);

  const ehBrasil = (a) => !normalizarTexto(a.pais) || ["brasil", "brazil"].includes(normalizarTexto(a.pais));
  const doAmbito = useMemo(
    () => (anciaos || []).filter((a) => ambito === "todos" || (ambito === "brasil" ? ehBrasil(a) : !ehBrasil(a))),
    [anciaos, ambito]
  );

  // Casas de oração e cidades de cada regional, pela planilha da CCB
  const dadosPlanilha = useMemo(() => {
    const m = new Map(); // chave -> { nome, onde, casas, cidades, exterior }
    if (!planilha) return m;
    const somar = (ra, onde, casas, exterior) => {
      const k = chaveRegional(ra);
      const g = m.get(k) || { nome: nomeBonito(ra), onde, casas: 0, cidades: 0, exterior };
      g.casas += casas;
      g.cidades += 1;
      m.set(k, g);
    };
    Object.entries(planilha.br || {}).forEach(([uf, linhas]) =>
      linhas.forEach(([, , ra, casas]) => somar(ra, (String(ra).split(" / ")[0].match(/-\s*([A-Z]{2})$/) || [])[1] || uf, casas, false))
    );
    Object.entries(planilha.ext || {}).forEach(([pais, linhas]) =>
      linhas.forEach(([, , ra, casas]) => somar(ra, formatarNomeProprio(pais.replace(/\s*\(.*?\)\s*/g, " ").trim()), casas, true))
    );
    return m;
  }, [planilha]);

  const tempoDe = (a) => calcularTempo(a.data_ordenacao, a.data_falecimento, a.status);
  const ordenacoesDe = (a) => {
    const e = indice?.buscar(a.nome, a.data_ordenacao);
    return e ? e.qtdAnciaos + e.qtdDiaconos : 0;
  };

  // Uma linha por regional (cadastros + planilha)
  const regionais = useMemo(() => {
    const m = new Map();
    const linha = (k) =>
      m.get(k) ||
      m.set(k, { chave: k, nome: "", onde: "", anciaos: 0, ativos: 0, casas: null, cidades: null, maisAntigoVivo: null, exterior: null }).get(k);
    doAmbito.forEach((a) => {
      const k = chaveRegional(a.regional_administrativa);
      if (!k) return;
      const g = linha(k);
      if (!g.nome) g.nome = nomeBonito(a.regional_administrativa);
      if (!g.onde) g.onde = ehBrasil(a) ? a.estado || "" : a.pais || "";
      if (g.exterior === null) g.exterior = !ehBrasil(a);
      g.anciaos += 1;
      const t = tempoDe(a);
      (g.lista || (g.lista = [])).push({ ...a, tempo: t });
      if ((a.status || "ativo") === "ativo") {
        g.ativos += 1;
        if (typeof t === "number") {
          g.somaTempo = (g.somaTempo || 0) + t;
          g.qtdTempo = (g.qtdTempo || 0) + 1;
        }
        if (typeof t === "number" && (!g.maisAntigoVivo || t > g.maisAntigoVivo.tempo)) g.maisAntigoVivo = { ...a, tempo: t };
      }
    });
    dadosPlanilha.forEach((p, k) => {
      if (ambito === "brasil" && p.exterior) return;
      if (ambito === "exterior" && !p.exterior) return;
      const g = linha(k);
      g.nome = p.nome;
      g.onde = p.onde;
      g.casas = p.casas;
      g.cidades = p.cidades;
      g.exterior = p.exterior;
    });
    return [...m.values()].map((g) => ({
      ...g,
      tempoMedio: g.qtdTempo ? g.somaTempo / g.qtdTempo : null,
      // anciães da regional, do mais antigo (data de ordenação) ao mais novo
      lista: (g.lista || [])
        .filter((a) => a.data_ordenacao && /^\d{4}-\d{2}-\d{2}$/.test(a.data_ordenacao))
        .sort((a, b) => a.data_ordenacao.localeCompare(b.data_ordenacao)),
    }));
  }, [doAmbito, dadosPlanilha, ambito]);

  const destaques = useMemo(() => {
    const comAnc = regionais.filter((r) => r.anciaos > 0);
    const comCasas = regionais.filter((r) => r.casas !== null && r.casas > 0);
    const por = (l, c, desc) => [...l].sort((a, b) => (desc ? b[c] - a[c] : a[c] - b[c]))[0];
    return {
      maisAnc: por(comAnc, "anciaos", true),
      menosAnc: por(comAnc, "anciaos", false),
      semAnc: regionais.filter((r) => r.anciaos === 0).length,
      maisCasas: por(comCasas, "casas", true),
      menosCasas: por(comCasas, "casas", false),
    };
  }, [regionais]);

  const regionaisOrdenadas = useMemo(() => {
    const val = (r) =>
      ordemReg.campo === "nome" ? r.nome : ordemReg.campo === "antigo" ? r.maisAntigoVivo?.tempo ?? -1 : ordemReg.campo === "tempoMedio" ? r.tempoMedio ?? -1 : r[ordemReg.campo] ?? -1;
    return [...regionais].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "string" ? x.localeCompare(y, "pt-BR") : x - y;
      return ordemReg.desc ? -c : c;
    });
  }, [regionais, ordemReg]);

  // Ranking de anciães
  const listaAnc = useMemo(() => {
    let l = doAmbito.filter((a) => a.data_ordenacao && /^\d{4}-\d{2}-\d{2}$/.test(a.data_ordenacao));
    if (situacaoAnc !== "todos") l = l.filter((a) => (a.status || "ativo") === situacaoAnc);
    if (regionalAnc) l = l.filter((a) => chaveRegional(a.regional_administrativa) === regionalAnc);
    const comValor = l.map((a) => ({ ...a, tempo: tempoDe(a), ordenacoes: ordemAnc === "ordenacoes" ? ordenacoesDe(a) : null }));
    if (ordemAnc === "antigos") comValor.sort((a, b) => a.data_ordenacao.localeCompare(b.data_ordenacao));
    else if (ordemAnc === "tempo") comValor.sort((a, b) => (typeof b.tempo === "number" ? b.tempo : -1) - (typeof a.tempo === "number" ? a.tempo : -1));
    else comValor.sort((a, b) => b.ordenacoes - a.ordenacoes || a.data_ordenacao.localeCompare(b.data_ordenacao));
    return comValor;
  }, [doAmbito, situacaoAnc, regionalAnc, ordemAnc, indice]);

  // Recordes da história (sem filtro de situação)
  const recordes = useMemo(() => {
    const validos = doAmbito.filter((a) => a.data_ordenacao && /^\d{4}-\d{2}-\d{2}$/.test(a.data_ordenacao));
    const primeiro = [...validos].sort((a, b) => a.data_ordenacao.localeCompare(b.data_ordenacao))[0];
    const maiorTempo = validos
      .map((a) => ({ ...a, tempo: tempoDe(a) }))
      .filter((a) => typeof a.tempo === "number")
      .sort((a, b) => b.tempo - a.tempo)[0];
    const vivoMaisAntigo = validos
      .filter((a) => (a.status || "ativo") === "ativo")
      .sort((a, b) => a.data_ordenacao.localeCompare(b.data_ordenacao))[0];
    return { primeiro, maiorTempo, vivoMaisAntigo };
  }, [doAmbito]);

  function abrirRanking(ordem, situacao, regional = "") {
    setOrdemAnc(ordem);
    setSituacaoAnc(situacao);
    setRegionalAnc(regional);
    setQtdMostrar(50);
    setTimeout(() => document.getElementById("ranking-anciaos")?.scrollIntoView({ behavior: "smooth" }), 50);
  }

  if (!anciaos) return <div className="empty-state">Carregando...</div>;

  const cab = (campo, rotulo, alinhar = "right") => (
    <th
      style={{ textAlign: alinhar, cursor: "pointer", whiteSpace: "nowrap" }}
      onClick={() => setOrdemReg((o) => ({ campo, desc: o.campo === campo ? !o.desc : campo !== "nome" }))}
      title="Clique para ordenar"
    >
      {rotulo} {ordemReg.campo === campo ? (ordemReg.desc ? "▼" : "▲") : ""}
    </th>
  );
  const cartao = (titulo, principal, detalhe, acao) => (
    <div className="numeros-local-item">
      <span>{titulo}</span>
      <b>{principal || "—"}</b>
      {detalhe && <span>{detalhe}</span>}
      {acao && (
        <button type="button" className="link-botao" style={{ paddingLeft: 0, textAlign: "left" }} onClick={acao.fazer}>
          {acao.rotulo}
        </button>
      )}
    </div>
  );
  const linkAnc = (a) => <Link href={`/anciao/${a.id}`}>{formatarNomeProprio(a.nome)}</Link>;

  return (
    <div>
      <div className="painel">
        <div className="barra-filtros">
          <div className="abas">
            {[["todos", "Brasil e exterior"], ["brasil", "Só Brasil"], ["exterior", "Só exterior"]].map(([v, r]) => (
              <button key={v} type="button" className={ambito === v ? "ativa" : ""} onClick={() => { setAmbito(v); setRegionalAnc(""); }}>
                {r}
              </button>
            ))}
          </div>
        </div>
        <h2>Recordes</h2>
        <div className="numeros-local">
          {cartao(
            "Ancião mais antigo da história (1ª ordenação)",
            recordes.primeiro && linkAnc(recordes.primeiro),
            recordes.primeiro && `ordenado em ${fmtData(recordes.primeiro.data_ordenacao)}`,
            { rotulo: "ver a lista dos mais antigos →", fazer: () => abrirRanking("antigos", "todos") }
          )}
          {cartao(
            "Maior tempo de ministério já registrado",
            recordes.maiorTempo && linkAnc(recordes.maiorTempo),
            recordes.maiorTempo && `${fmtAnos(recordes.maiorTempo.tempo)} · ${STATUS_LABELS[recordes.maiorTempo.status] || "Ativo"}`,
            { rotulo: "ver a lista por tempo de ministério →", fazer: () => abrirRanking("tempo", "todos") }
          )}
          {cartao(
            "Ancião vivo (ativo) mais antigo",
            recordes.vivoMaisAntigo && linkAnc(recordes.vivoMaisAntigo),
            recordes.vivoMaisAntigo && `desde ${fmtData(recordes.vivoMaisAntigo.data_ordenacao)} · ${fmtAnos(tempoDe(recordes.vivoMaisAntigo))}`,
            { rotulo: "ver a lista dos vivos mais antigos →", fazer: () => abrirRanking("antigos", "ativo") }
          )}
        </div>
      </div>

      <div className="painel">
        <h2>Regionais</h2>
        <div className="numeros-local" style={{ marginBottom: 14 }}>
          {cartao("Mais anciães", destaques.maisAnc?.nome, destaques.maisAnc && `${destaques.maisAnc.anciaos.toLocaleString("pt-BR")} anciães`)}
          {cartao(
            "Menos anciães",
            destaques.menosAnc?.nome,
            destaques.menosAnc &&
              `${destaques.menosAnc.anciaos} ${destaques.menosAnc.anciaos === 1 ? "ancião" : "anciães"}${destaques.semAnc ? ` · ${destaques.semAnc} regionais sem nenhum` : ""}`
          )}
          {cartao("Mais casas de oração", destaques.maisCasas?.nome, destaques.maisCasas && `${destaques.maisCasas.casas.toLocaleString("pt-BR")} casas`)}
          {cartao("Menos casas de oração", destaques.menosCasas?.nome, destaques.menosCasas && `${destaques.menosCasas.casas.toLocaleString("pt-BR")} ${destaques.menosCasas.casas === 1 ? "casa" : "casas"}`)}
        </div>
        <div className="barra-filtros">
          <label className="painel-ajuda" style={{ margin: 0, display: "inline-flex", gap: 6, alignItems: "center" }}>
            Mostrar dentro de cada regional:
            <select value={porRegional} onChange={(e) => setPorRegional(Number(e.target.value))}>
              <option value={0}>só a tabela</option>
              <option value={3}>os 3 anciães mais antigos</option>
              <option value={5}>os 5 mais antigos</option>
              <option value={10}>os 10 mais antigos</option>
              <option value={100000}>todos, do mais antigo ao mais novo</option>
            </select>
          </label>
          <label className="painel-ajuda" style={{ margin: 0, display: "inline-flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={incluirFalecidosReg} onChange={(e) => setIncluirFalecidosReg(e.target.checked)} />
            incluir falecidos e afastados
          </label>
        </div>
        <p className="painel-ajuda">
          Clique no título de uma coluna para ordenar e no ▸ para abrir a lista de anciães da regional. Casas de oração e cidades:{" "}
          {planilha?.fonte || "planilha da CCB"}.
        </p>
        <div style={{ overflowX: "auto", maxHeight: 520, overflowY: "auto" }}>
          <table className="tabela">
            <thead style={{ position: "sticky", top: 0 }}>
              <tr>
                {cab("nome", "Regional", "left")}
                <th>Estado / país</th>
                {cab("anciaos", "Anciães")}
                {cab("ativos", "Ativos")}
                {cab("casas", "Casas")}
                {cab("tempoMedio", "Tempo médio (ativos)")}
                {cab("antigo", "Ancião vivo mais antigo", "left")}
              </tr>
            </thead>
            <tbody>
              {regionaisOrdenadas.map((r) => {
                const aberta = abertas.has(r.chave);
                const lista = r.lista.filter((a) => incluirFalecidosReg || (a.status || "ativo") === "ativo");
                const qtd = aberta ? Math.max(porRegional, 100000) : porRegional;
                const alternar = () =>
                  setAbertas((s0) => {
                    const n = new Set(s0);
                    if (n.has(r.chave)) n.delete(r.chave);
                    else n.add(r.chave);
                    return n;
                  });
                return (
                  <Fragment key={r.chave}>
                    <tr>
                      <td>
                        {r.lista.length > 0 && (
                          <button type="button" className="link-botao" style={{ padding: "0 6px 0 0", textDecoration: "none" }} onClick={alternar} aria-label="Abrir lista">
                            {aberta ? "▾" : "▸"}
                          </button>
                        )}
                        <a href="#" onClick={(e) => { e.preventDefault(); abrirRanking(ordemAnc, situacaoAnc, r.chave); }}>{r.nome}</a>
                      </td>
                      <td>{r.onde || "—"}</td>
                      <td style={{ textAlign: "right" }}>{r.anciaos.toLocaleString("pt-BR")}</td>
                      <td style={{ textAlign: "right" }}>{r.ativos.toLocaleString("pt-BR")}</td>
                      <td style={{ textAlign: "right" }}>{r.casas === null ? "—" : r.casas.toLocaleString("pt-BR")}</td>
                      <td style={{ textAlign: "right" }}>{r.tempoMedio === null ? "—" : `${r.tempoMedio.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} anos`}</td>
                      <td>{r.maisAntigoVivo ? <>{linkAnc(r.maisAntigoVivo)} <span className="painel-ajuda">({fmtAnos(r.maisAntigoVivo.tempo)})</span></> : "—"}</td>
                    </tr>
                    {qtd > 0 && lista.length > 0 && (
                      <tr className="linha-sublista">
                        <td colSpan={7}>
                          <ol className="sublista-anciaos">
                            {lista.slice(0, qtd).map((a) => (
                              <li key={a.id}>
                                {linkAnc(a)}{" "}
                                <span className="painel-ajuda">
                                  desde {a.data_ordenacao.slice(0, 4)} · {fmtAnos(a.tempo)}
                                  {(a.status || "ativo") !== "ativo" ? ` · ${STATUS_LABELS[a.status] || a.status}` : ""}
                                </span>
                              </li>
                            ))}
                          </ol>
                          {lista.length > qtd && (
                            <button type="button" className="link-botao" style={{ paddingLeft: 0 }} onClick={alternar}>
                              ver todos os {lista.length}
                            </button>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="painel" id="ranking-anciaos">
        <h2>Ranking de anciães</h2>
        <div className="barra-filtros">
          <select value={ordemAnc} onChange={(e) => { setOrdemAnc(e.target.value); setQtdMostrar(50); }}>
            <option value="antigos">Mais antigos primeiro (data de ordenação)</option>
            <option value="tempo">Maior tempo de ministério</option>
            <option value="ordenacoes">Quem mais ordenou (anciães + diáconos)</option>
          </select>
          <select value={situacaoAnc} onChange={(e) => { setSituacaoAnc(e.target.value); setQtdMostrar(50); }}>
            <option value="ativo">Só vivos (ativos)</option>
            <option value="todos">Todos</option>
            <option value="falecido">Só falecidos</option>
          </select>
          <select value={regionalAnc} onChange={(e) => { setRegionalAnc(e.target.value); setQtdMostrar(50); }}>
            <option value="">Todas as regionais</option>
            {[...regionais].filter((r) => r.anciaos > 0).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map((r) => (
              <option key={r.chave} value={r.chave}>{r.nome}</option>
            ))}
          </select>
        </div>
        {ordemAnc === "ordenacoes" && !indice && <p className="painel-ajuda">Calculando as ordenações…</p>}
        <div style={{ overflowX: "auto" }}>
          <table className="tabela">
            <thead>
              <tr>
                <th>#</th>
                <th>Ancião</th>
                <th>Regional</th>
                <th>Ordenado em</th>
                <th>Tempo</th>
                {ordemAnc === "ordenacoes" && <th style={{ textAlign: "right" }}>Ordenações</th>}
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {listaAnc.slice(0, qtdMostrar).map((a, i) => (
                <tr key={a.id}>
                  <td>{i + 1}</td>
                  <td>{linkAnc(a)}</td>
                  <td>{a.regional_administrativa ? nomeBonito(a.regional_administrativa) : "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtData(a.data_ordenacao)}</td>
                  <td>{fmtAnos(a.tempo)}</td>
                  {ordemAnc === "ordenacoes" && <td style={{ textAlign: "right" }}>{a.ordenacoes}</td>}
                  <td>{STATUS_LABELS[a.status] || "Ativo"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {listaAnc.length > qtdMostrar && (
          <button type="button" className="btn small" style={{ marginTop: 10 }} onClick={() => setQtdMostrar((q) => q + 100)}>
            Mostrar mais ({(listaAnc.length - qtdMostrar).toLocaleString("pt-BR")} restantes)
          </button>
        )}
      </div>
    </div>
  );
}

export default function CompararRegionaisPage() {
  const [aba, setAba] = useState("comparar");
  return (
    <div className="page">
      <TopoSimples titulo="Comparar regionais" />
      <div className="barra-filtros">
        <div className="abas">
          <button type="button" className={aba === "comparar" ? "ativa" : ""} onClick={() => setAba("comparar")}>Comparar lado a lado</button>
          <button type="button" className={aba === "rankings" ? "ativa" : ""} onClick={() => setAba("rankings")}>Rankings e recordes</button>
          <button type="button" className={aba === "regioes" ? "ativa" : ""} onClick={() => setAba("regioes")}>Regiões do Brasil</button>
        </div>
      </div>
      {aba === "comparar" ? <Comparar /> : aba === "regioes" ? <RegioesBrasil /> : <Rankings />}
    </div>
  );
}

import { STATUS_LABELS } from "./status";

const ROTULO_DATA_FIM = {
  falecido: "Falecimento",
  afastado: "Afastamento",
  renunciou: "Renúncia",
  mudou_cidade: "Mudança",
};

// Cores da faixa do nome, de acordo com a situação do ancião
const STATUS_CORES = {
  ativo: { escuro: "#1f4a29", claro: "#4f9a63", texto: "#ffffff" }, // verde
  falecido: { escuro: "#6f7684", claro: "#c9ced8", texto: "#11151c" }, // cinza-prata (como na galeria)
  afastado: { escuro: "#7a1d18", claro: "#d0493f", texto: "#ffffff" }, // vermelho
  renunciou: { escuro: "#7a1d18", claro: "#d0493f", texto: "#ffffff" }, // vermelho (mesma cor de afastado)
  mudou_cidade: { escuro: "#7a6a2b", claro: "#d4bd63", texto: "#2a2410" }, // amarelo
};

export function formatarData(data) {
  if (!data) return "";
  const [ano, mes, dia] = data.split("-");
  return `${dia}/${mes}/${ano}`;
}

export function calcularTempo(dataOrdenacao, dataFalecimento, status) {
  if (!dataOrdenacao) return null;
  // Falecido/afastado/renunciou sem data de término: não dá pra contar os anos.
  if (!dataFalecimento && ["falecido", "afastado", "renunciou"].includes(status)) return "--";
  const inicio = new Date(dataOrdenacao);
  const fim = dataFalecimento ? new Date(dataFalecimento) : new Date();
  let anos = fim.getFullYear() - inicio.getFullYear();
  const aindaNaoFezAniversario =
    fim.getMonth() < inicio.getMonth() ||
    (fim.getMonth() === inicio.getMonth() && fim.getDate() < inicio.getDate());
  if (aindaNaoFezAniversario) anos -= 1;
  return anos;
}

function wrapText(ctx, texto, maxWidth) {
  const palavras = texto.split(" ");
  const linhas = [];
  let atual = "";
  for (const palavra of palavras) {
    const teste = atual ? `${atual} ${palavra}` : palavra;
    if (ctx.measureText(teste).width > maxWidth && atual) {
      linhas.push(atual);
      atual = palavra;
    } else {
      atual = teste;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

async function carregarImagem(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

export async function gerarImagemCartao(anciao, urlFoto, { comMarca = true } = {}) {
  const W = 1300;
  const H = 730;
  const PHOTO_W = 620;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, W, H);

  const PAD = 22;
  ctx.fillStyle = "#f5f0e6";
  ctx.fillRect(0, 0, PHOTO_W, H);

  if (urlFoto) {
    try {
      const img = await carregarImagem(urlFoto);
      const areaW = PHOTO_W - PAD * 2;
      const areaH = H - PAD * 2;
      const escala = Math.max(areaW / img.width, areaH / img.height);
      const drawW = img.width * escala;
      const drawH = img.height * escala;
      const dx = PAD + (areaW - drawW) / 2;
      const dy = PAD + (areaH - drawH) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect(PAD, PAD, areaW, areaH);
      ctx.clip();
      ctx.drawImage(img, dx, dy, drawW, drawH);
      ctx.restore();
    } catch (e) {
      ctx.fillStyle = "#8a8368";
      ctx.font = "24px Georgia";
      ctx.textAlign = "center";
      ctx.fillText("sem foto", PHOTO_W / 2, H / 2);
    }
  } else {
    ctx.fillStyle = "#8a8368";
    ctx.font = "24px Georgia";
    ctx.textAlign = "center";
    ctx.fillText("sem foto", PHOTO_W / 2, H / 2);
  }

  const bandY = 70;
  const bandH = 150;
  const cores = STATUS_CORES[anciao.status] || STATUS_CORES.ativo;
  const grad = ctx.createLinearGradient(PHOTO_W, bandY, W, bandY);
  grad.addColorStop(0, cores.escuro);
  grad.addColorStop(0.5, cores.claro);
  grad.addColorStop(1, cores.escuro);
  ctx.fillStyle = grad;
  ctx.fillRect(PHOTO_W, bandY, W - PHOTO_W, bandH);

  ctx.fillStyle = cores.texto || "#ffffff";
  ctx.font = "bold 40px Georgia";
  ctx.textAlign = "center";
  const nomeLinhas = wrapText(ctx, (anciao.nome || "").toUpperCase(), W - PHOTO_W - 60);
  const nomeLinhaAltura = 46;
  const nomeInicioY = bandY + bandH / 2 - ((nomeLinhas.length - 1) * nomeLinhaAltura) / 2 + 12;
  nomeLinhas.forEach((linha, i) => {
    ctx.fillText(linha, PHOTO_W + (W - PHOTO_W) / 2, nomeInicioY + i * nomeLinhaAltura);
  });

  ctx.textAlign = "left";
  ctx.fillStyle = "#f2ede1";
  ctx.font = "26px Georgia";
  const textX = PHOTO_W + 55;
  const bulletMaxWidth = W - textX - 40;
  let y = bandY + bandH + 70;
  const lineHeight = 38;
  const bulletGap = 22;

  const tempo = calcularTempo(anciao.data_ordenacao, anciao.data_falecimento, anciao.status);
  const localizacao = [anciao.comum, anciao.cidade, anciao.estado, anciao.pais]
    .filter(Boolean)
    .join(" - ");

  const itens = [];
  if (localizacao) itens.push(`Comum: ${localizacao}`);
  if (anciao.regional_administrativa) itens.push(`Regional administrativa: ${anciao.regional_administrativa}`);
  if (tempo !== null) itens.push(`Tempo de Ancião: ${tempo === "--" ? "--" : `${tempo} Anos`}`);
  if (anciao.data_falecimento) {
    const rotulo = ROTULO_DATA_FIM[anciao.status] || "Falecimento";
    itens.push(`${rotulo}: ${formatarData(anciao.data_falecimento)}.`);
  }
  if (anciao.data_ordenacao) itens.push(`Ordenado em: ${formatarData(anciao.data_ordenacao)}.`);
  if (anciao.ordenado_por) itens.push(`Ordenado por: ${anciao.ordenado_por}`);
  if (anciao.foiDiacono) itens.push(anciao.foiDiacono);
  if (anciao.status && anciao.status !== "ativo") {
    itens.push(`Situação: ${STATUS_LABELS[anciao.status] || anciao.status}`);
  }
  if (anciao.observacoes) itens.push(`Observações: ${anciao.observacoes}`);
  (anciao.ordenadorLinhas || []).forEach((l) => itens.push(l));

  // Reduz a letra se houver muitos itens, pra tudo caber no cartão
  const espacoDisponivel = H - 30 - y;
  let tamanho = 26;
  let lh = lineHeight;
  let gap = bulletGap;
  let blocos = [];
  for (;;) {
    ctx.font = `${tamanho}px Georgia`;
    blocos = itens.map((item) => wrapText(ctx, item, bulletMaxWidth));
    const total = blocos.reduce((t, b) => t + b.length * lh + gap, 0);
    if (total <= espacoDisponivel || tamanho <= 17) break;
    tamanho -= 1;
    lh = Math.round(tamanho * 1.45);
    gap = Math.max(6, Math.round(tamanho * 0.6));
  }
  ctx.font = `${tamanho}px Georgia`;
  blocos.forEach((linhas) => {
    ctx.fillText("•", textX, y);
    linhas.forEach((linha, i) => {
      ctx.fillText(linha, textX + 26, y + i * lh);
    });
    y += linhas.length * lh + gap;
  });

  if (comMarca) marcaDagua(ctx, W, H);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.93);
  });
}

// Marca d'água de propriedade em todo cartão baixado
export const TEXTO_MARCA = "Acervo de Willian Villaroel Domingues colecionador";

function marcaDagua(ctx, W, H) {
  ctx.save();
  // 1) Texto repetido na diagonal, discreto, sobre o cartão inteiro
  ctx.translate(W / 2, H / 2);
  ctx.rotate((-24 * Math.PI) / 180);
  ctx.font = "bold 30px Georgia";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const passoX = ctx.measureText(TEXTO_MARCA).width + 120;
  const passoY = 120;
  for (let y = -H; y <= H; y += passoY) {
    const desloc = (Math.round(y / passoY) % 2) * (passoX / 2);
    for (let x = -W * 1.2; x <= W * 1.2; x += passoX) {
      // sombra escura + texto claro: aparece tanto na foto quanto no fundo
      ctx.fillStyle = "rgba(0,0,0,0.08)";
      ctx.fillText(TEXTO_MARCA, x + desloc + 1.5, y + 1.5);
      ctx.fillStyle = "rgba(255,255,255,0.11)";
      ctx.fillText(TEXTO_MARCA, x + desloc, y);
    }
  }
  ctx.restore();

  // 2) Faixa de propriedade no rodapé
  ctx.save();
  const altura = 34;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, H - altura, W, altura);
  ctx.font = "italic 17px Georgia";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(245,240,230,0.92)";
  ctx.fillText(TEXTO_MARCA, W / 2, H - altura / 2);
  ctx.restore();
}

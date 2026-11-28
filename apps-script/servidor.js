/*
 * Servidor do ranking (Google Apps Script + Google Planilhas).
 * No Apps Script este arquivo fica DEPOIS do motor.js (o build junta os dois em Codigo.gs).
 *
 * Travas contra trapaça:
 *  1. Toda partida começa no servidor: ele cria a sessão e a semente das perguntas.
 *  2. A sessão vale 1 envio só e expira em 1 hora.
 *  3. O servidor gera a mesma sequência de perguntas e confere a ordem das respostas.
 *  4. Os pontos são RECALCULADOS no servidor com o mesmo motor (o número do navegador é ignorado).
 *  5. Tempo mínimo e máximo por resposta + tempo real desde o início da partida.
 *  6. Cada poder só pode ser usado 1 vez.
 *  7. Apelido limpo (tamanho, caracteres e palavras proibidas).
 *  8. Limite de envios por apelido e de partidas iniciadas por minuto.
 *  9. LockService evita gravações simultâneas na planilha.
 */
var URL_PERGUNTAS = "https://isaac-andrade07.github.io/code-quiz-arena/data/perguntas.json";
var ABA_PARTIDAS = "Partidas";
var CABECALHO = ["Data", "Apelido", "Modo", "Linguagem", "Pontos", "Acertos", "Erros", "Pulos", "Combo máx.", "Duração (s)", "Motivo", "Sessão"];
var SESSAO_SEG = 3600;
var MAX_ENVIOS_POR_NOME_10MIN = 5;
var MAX_INICIOS_POR_MINUTO = 120;

function criarServidor(dep) {
  var Motor = dep.Motor;

  function resposta(obj) {
    return obj;
  }

  function carregarBanco() {
    var cache = dep.cache.get("banco");
    if (cache) return JSON.parse(cache);
    var texto = dep.buscarPerguntas();
    var banco = JSON.parse(texto);
    try {
      dep.cache.put("banco", texto, 600);
    } catch (e) {
      /* texto grande demais para o cache: segue sem cache */
    }
    return banco;
  }

  function contar(chave, janelaSeg) {
    var n = Number(dep.cache.get(chave) || 0) + 1;
    dep.cache.put(chave, String(n), janelaSeg);
    return n;
  }

  function iniciar(dados) {
    var modo = String(dados.modo || "");
    var linguagem = String(dados.linguagem || "");
    if (!Motor.MODOS[modo]) throw new Error("Modo inválido");
    if (!Motor.LINGUAGENS[linguagem]) throw new Error("Linguagem inválida");
    var minuto = Math.floor(dep.agora() / 60000);
    if (contar("inicios_" + minuto, 120) > MAX_INICIOS_POR_MINUTO) throw new Error("Muitas partidas agora, tente em 1 minuto");

    var sessao = dep.uuid();
    var semente = Math.floor(dep.aleatorio() * 4294967296) >>> 0;
    var criadaEm = dep.agora();
    dep.cache.put("s_" + sessao, JSON.stringify({ modo: modo, linguagem: linguagem, semente: semente, criadaEm: criadaEm }), SESSAO_SEG);
    return resposta({ ok: true, sessao: sessao, semente: semente });
  }

  function enviar(dados) {
    var sessao = String(dados.sessao || "");
    var bruto = dep.cache.get("s_" + sessao);
    if (!bruto) throw new Error("Sessão inválida ou expirada");
    var s = JSON.parse(bruto);
    var nome = Motor.normalizarNome(dados.nome);

    return dep.travar(function () {
      if (dep.cache.get("u_" + sessao)) throw new Error("Esta partida já foi enviada");
      if (contar("n_" + nome.toLowerCase(), 600) > MAX_ENVIOS_POR_NOME_10MIN) {
        throw new Error("Muitos envios com esse apelido. Espere alguns minutos");
      }

      var respostas = (dados.respostas || []).map(function (r) {
        return {
          id: String(r.id),
          escolha: r.escolha === null || r.escolha === undefined ? null : Number(r.escolha),
          ms: Number(r.ms),
          poder: r.poder || null,
        };
      });

      var banco = carregarBanco();
      var sequencia = Motor.gerarSequencia(banco, s.modo, s.linguagem, s.semente);
      var estado = Motor.simular(sequencia, s.modo, respostas);

      // tempo real: não dá para ter respondido mais rápido do que o relógio do servidor permite
      var decorrido = dep.agora() - s.criadaEm;
      if (decorrido + Motor.TOLERANCIA_MS * 2 < estado.tempoTotalMs) throw new Error("Tempo da partida inconsistente");

      dep.cache.put("u_" + sessao, "1", SESSAO_SEG);
      dep.gravar([
        new Date(dep.agora()),
        nome,
        Motor.MODOS[s.modo].nome,
        Motor.LINGUAGENS[s.linguagem],
        estado.pontos,
        estado.acertos,
        estado.erros,
        estado.pulos,
        estado.maxCombo,
        Math.round(estado.tempoTotalMs / 1000),
        estado.motivo || (s.modo === "relampago" ? "tempo" : "parcial"),
        sessao,
      ]);
      dep.cache.remove("rank_" + s.modo + "_" + s.linguagem);

      var top = ranking({ modo: s.modo, linguagem: s.linguagem }).top;
      var posicao = 0;
      for (var i = 0; i < top.length; i++) {
        if (top[i].nome === nome && top[i].pontos === estado.pontos) {
          posicao = i + 1;
          break;
        }
      }
      return resposta({ ok: true, pontos: estado.pontos, acertos: estado.acertos, posicao: posicao });
    });
  }

  function ranking(dados) {
    var modo = String(dados.modo || "classico");
    var linguagem = String(dados.linguagem || "mista");
    if (!Motor.MODOS[modo] || !Motor.LINGUAGENS[linguagem]) throw new Error("Filtro inválido");
    var chave = "rank_" + modo + "_" + linguagem;
    var cache = dep.cache.get(chave);
    if (cache) return JSON.parse(cache);

    var nomeModo = Motor.MODOS[modo].nome;
    var nomeLing = Motor.LINGUAGENS[linguagem];
    var melhores = {};
    var total = 0;
    dep.ler().forEach(function (l) {
      if (l[2] !== nomeModo || l[3] !== nomeLing) return;
      total++;
      var nome = String(l[1]);
      var chaveNome = nome.toLowerCase();
      var pontos = Number(l[4]);
      // ranking mostra o MELHOR resultado de cada apelido
      if (!melhores[chaveNome] || pontos > melhores[chaveNome].pontos) {
        melhores[chaveNome] = { nome: nome, pontos: pontos, acertos: Number(l[5]), combo: Number(l[8]), data: l[0] };
      }
    });
    var top = Object.keys(melhores)
      .map(function (k) {
        return melhores[k];
      })
      .sort(function (a, b) {
        return b.pontos - a.pontos || new Date(a.data) - new Date(b.data);
      })
      .slice(0, 10)
      .map(function (r) {
        return { nome: r.nome, pontos: r.pontos, acertos: r.acertos, combo: r.combo };
      });
    var res = { ok: true, top: top, partidas: total };
    dep.cache.put(chave, JSON.stringify(res), 60);
    return res;
  }

  function tratar(acao, dados) {
    try {
      if (acao === "iniciar") return iniciar(dados);
      if (acao === "enviar") return enviar(dados);
      if (acao === "ranking") return ranking(dados);
      throw new Error("Ação desconhecida");
    } catch (e) {
      return { ok: false, erro: e.message };
    }
  }

  return { tratar: tratar };
}

// ---------------- ligação com os serviços do Google ----------------
function servidorGoogle() {
  var planilha = SpreadsheetApp.getActiveSpreadsheet();
  function aba() {
    var a = planilha.getSheetByName(ABA_PARTIDAS);
    if (!a) {
      a = planilha.insertSheet(ABA_PARTIDAS);
      a.appendRow(CABECALHO);
      a.setFrozenRows(1);
      a.getRange(1, 1, 1, CABECALHO.length).setFontWeight("bold").setBackground("#0b1220").setFontColor("#f7df1e");
    }
    return a;
  }
  var cache = CacheService.getScriptCache();
  return criarServidor({
    Motor: Motor,
    cache: {
      get: function (k) { return cache.get(k); },
      put: function (k, v, s) { cache.put(k, v, s); },
      remove: function (k) { cache.remove(k); },
    },
    agora: function () { return Date.now(); },
    aleatorio: Math.random,
    uuid: function () { return Utilities.getUuid(); },
    buscarPerguntas: function () { return UrlFetchApp.fetch(URL_PERGUNTAS).getContentText(); },
    travar: function (fn) {
      var lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try { return fn(); } finally { lock.releaseLock(); }
    },
    gravar: function (linha) { aba().appendRow(linha); },
    ler: function () {
      var a = aba();
      var n = a.getLastRow() - 1;
      return n > 0 ? a.getRange(2, 1, n, CABECALHO.length).getValues() : [];
    },
  });
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  return json(servidorGoogle().tratar(p.acao || "ranking", p));
}

function doPost(e) {
  var dados = {};
  try {
    dados = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (err) {
    return json({ ok: false, erro: "JSON inválido" });
  }
  return json(servidorGoogle().tratar(dados.acao, dados));
}

/** Rode 1x pelo editor para criar a aba e autorizar o script. */
function configurar() {
  var r = servidorGoogle().tratar("ranking", { modo: "classico", linguagem: "mista" }); // cria a aba Partidas
  UrlFetchApp.fetch(URL_PERGUNTAS); // pede a permissão de acessar a internet
  Logger.log(JSON.stringify(r));
}

if (typeof module !== "undefined" && module.exports) module.exports = { criarServidor: criarServidor };

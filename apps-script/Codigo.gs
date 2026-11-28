// ARQUIVO GERADO por scripts/gerar-apps-script.js. Não edite aqui.
// Cole este conteúdo inteiro no editor do Google Apps Script (Código.gs).

/*
 * Motor do Code Quiz Arena.
 * Regras do jogo em funções puras: o MESMO arquivo roda no navegador, nos testes (Node)
 * e no servidor (Google Apps Script). Assim o servidor recalcula a pontuação de cada
 * partida e não confia no número que o navegador envia.
 */
(function (raiz) {
  "use strict";

  var MODOS = {
    classico: { nome: "Clássico", vidas: 3, perguntas: 10, limiteMs: 20000 },
    sobrevivencia: { nome: "Sobrevivência", vidas: 3, perguntas: Infinity, limiteMs: 15000 },
    relampago: { nome: "Relâmpago", vidas: Infinity, perguntas: Infinity, totalMs: 60000 },
  };

  var LINGUAGENS = {
    javascript: "JavaScript",
    python: "Python",
    sql: "SQL",
    htmlcss: "HTML & CSS",
    mista: "Mista (todas)",
  };

  var PODERES = {
    meio: { nome: "50/50", desc: "Elimina 2 alternativas erradas (a pergunta vale metade)" },
    tempo: { nome: "+10s", desc: "Dá 10 segundos extras nesta pergunta" },
    pular: { nome: "Pular", desc: "Pula a pergunta sem perder vida nem combo" },
  };

  var MIN_MS = 900; // ninguém lê e responde em menos que isso
  var TOLERANCIA_MS = 1500; // atraso de rede/relógio
  var BONUS_TEMPO_MS = 10000;
  var BASE_NIVEL = { 1: 100, 2: 150, 3: 200 };

  // ---------- aleatoriedade com semente (igual no cliente e no servidor) ----------
  function rngSemente(semente) {
    var a = semente >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function embaralhar(lista, rng) {
    var copia = lista.slice();
    for (var i = copia.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = copia[i];
      copia[i] = copia[j];
      copia[j] = tmp;
    }
    return copia;
  }

  /**
   * Gera a sequência de perguntas de uma partida a partir da semente.
   * O servidor gera a mesma sequência e confere se o jogador respondeu exatamente essas.
   */
  function gerarSequencia(banco, modo, linguagem, semente) {
    if (!MODOS[modo]) throw new Error("Modo inválido");
    if (!LINGUAGENS[linguagem]) throw new Error("Linguagem inválida");
    var rng = rngSemente(semente);
    var filtradas = banco.filter(function (p) {
      return linguagem === "mista" || p.linguagem === linguagem;
    });
    if (!filtradas.length) throw new Error("Sem perguntas para essa linguagem");
    var mistura = embaralhar(filtradas, rng);

    if (modo === "relampago") return mistura;

    // dificuldade crescente: nível 1, depois 2, depois 3
    var porNivel = function (lista) {
      return lista.slice().sort(function (a, b) {
        return a.nivel - b.nivel;
      });
    };
    if (modo === "classico") return porNivel(mistura.slice(0, MODOS.classico.perguntas));
    return porNivel(mistura);
  }

  // ---------- estado da partida ----------
  function novoEstado(modo, totalPerguntas) {
    var cfg = MODOS[modo];
    if (!cfg) throw new Error("Modo inválido");
    return {
      modo: modo,
      total: totalPerguntas,
      vidas: cfg.vidas === Infinity ? null : cfg.vidas, // null = sem vidas (Relâmpago)
      pontos: 0,
      combo: 0,
      maxCombo: 0,
      acertos: 0,
      erros: 0,
      pulos: 0,
      respondidas: 0,
      tempoTotalMs: 0,
      poderes: { meio: false, tempo: false, pular: false },
      fim: false,
      motivo: null,
    };
  }

  function clonar(estado) {
    var e = {};
    for (var k in estado) e[k] = estado[k];
    e.poderes = { meio: estado.poderes.meio, tempo: estado.poderes.tempo, pular: estado.poderes.pular };
    return e;
  }

  function multiplicador(combo) {
    if (combo >= 8) return 3;
    if (combo >= 5) return 2;
    if (combo >= 3) return 1.5;
    return 1;
  }

  function limiteDaPergunta(modo, poder) {
    var cfg = MODOS[modo];
    if (!cfg.limiteMs) return Infinity;
    return cfg.limiteMs + (poder === "tempo" ? BONUS_TEMPO_MS : 0);
  }

  function calcularPontos(modo, pergunta, ms, combo, poder) {
    var base = BASE_NIVEL[pergunta.nivel] || 100;
    if (poder === "meio") base = base / 2;
    var bonus;
    if (modo === "relampago") {
      bonus = ms <= 3000 ? base * 0.3 : 0;
    } else {
      var lim = limiteDaPergunta(modo, poder);
      bonus = base * 0.5 * Math.max(0, 1 - ms / lim);
    }
    return Math.round((base + bonus) * multiplicador(combo));
  }

  /**
   * Aplica UMA resposta ao estado e devolve { estado, evento }.
   * resposta = { escolha: índice da opção original ou null, ms, poder: null|"meio"|"tempo"|"pular" }
   * Lança erro se a resposta for impossível (é isso que barra trapaça no servidor).
   */
  function aplicarResposta(estado, pergunta, resposta) {
    if (estado.fim) throw new Error("A partida já terminou");
    var modo = estado.modo;
    var poder = resposta.poder || null;
    var ms = Number(resposta.ms);
    if (!isFinite(ms) || ms < 0) throw new Error("Tempo inválido");

    if (poder !== null) {
      if (!PODERES[poder]) throw new Error("Poder inválido");
      if (estado.poderes[poder]) throw new Error("Poder já usado");
      if (modo === "relampago" && poder === "tempo") throw new Error("Poder indisponível no Relâmpago");
    }

    var limite = limiteDaPergunta(modo, poder);
    if (ms > limite + TOLERANCIA_MS) throw new Error("Tempo acima do limite");
    if (poder !== "pular" && resposta.escolha !== null && ms < MIN_MS) throw new Error("Resposta rápida demais");

    var e = clonar(estado);
    if (poder) e.poderes[poder] = true;
    e.respondidas++;
    e.tempoTotalMs += Math.min(ms, limite);

    if (modo === "relampago" && e.tempoTotalMs > MODOS.relampago.totalMs + TOLERANCIA_MS) {
      throw new Error("Tempo total excedido");
    }

    var evento;
    if (poder === "pular") {
      e.pulos++;
      evento = { tipo: "pulo", pontos: 0 };
    } else {
      var escolha = ms >= limite ? null : resposta.escolha;
      if (escolha !== null && (typeof escolha !== "number" || escolha < 0 || escolha >= pergunta.opcoes.length)) {
        throw new Error("Escolha inválida");
      }
      if (escolha === pergunta.correta) {
        e.combo++;
        e.maxCombo = Math.max(e.maxCombo, e.combo);
        e.acertos++;
        var pts = calcularPontos(modo, pergunta, ms, e.combo, poder);
        e.pontos += pts;
        evento = { tipo: "acerto", pontos: pts, multiplicador: multiplicador(e.combo) };
      } else {
        e.combo = 0;
        e.erros++;
        if (e.vidas !== null) e.vidas--;
        evento = { tipo: escolha === null ? "tempo" : "erro", pontos: 0 };
      }
    }

    if (e.vidas !== null && e.vidas <= 0) {
      e.fim = true;
      e.motivo = "sem_vidas";
    } else if (e.respondidas >= e.total) {
      e.fim = true;
      e.motivo = "completo";
    } else if (modo === "relampago" && e.tempoTotalMs >= MODOS.relampago.totalMs) {
      e.fim = true;
      e.motivo = "tempo";
    }
    return { estado: e, evento: evento };
  }

  /**
   * Refaz a partida inteira a partir das respostas (usado pelo servidor).
   * Confere se cada resposta corresponde à pergunta certa da sequência.
   */
  function simular(sequencia, modo, respostas) {
    if (!Array.isArray(respostas) || respostas.length === 0) throw new Error("Sem respostas");
    if (respostas.length > sequencia.length) throw new Error("Respostas demais");
    var estado = novoEstado(modo, sequencia.length);
    for (var i = 0; i < respostas.length; i++) {
      if (estado.fim) throw new Error("Respostas depois do fim da partida");
      if (respostas[i].id !== sequencia[i].id) throw new Error("Pergunta fora de ordem");
      estado = aplicarResposta(estado, sequencia[i], respostas[i]).estado;
    }
    if (modo !== "relampago" && !estado.fim) throw new Error("Partida incompleta");
    return estado;
  }

  // ---------- nome do jogador ----------
  var PROIBIDAS = ["admin", "porra", "caralho", "merda", "puta", "fdp", "viado", "buceta", "cu ", "pqp"];

  function normalizarNome(nome) {
    var limpo = String(nome == null ? "" : nome)
      .replace(/[<>"'`\\{}]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 16);
    if (limpo.length < 2) throw new Error("Apelido muito curto");
    var teste = (limpo.toLowerCase() + " ");
    for (var i = 0; i < PROIBIDAS.length; i++) {
      if (teste.indexOf(PROIBIDAS[i]) !== -1) throw new Error("Apelido não permitido");
    }
    return limpo;
  }

  // ---------- progressão local (XP, nível e conquistas) ----------
  function xpDaPartida(resultado) {
    return Math.round(resultado.pontos / 10) + resultado.acertos * 5;
  }

  function nivelPorXp(xp) {
    return Math.floor(Math.sqrt(xp / 50)) + 1;
  }

  function xpParaNivel(nivel) {
    return 50 * Math.pow(nivel - 1, 2);
  }

  var CONQUISTAS = [
    { id: "primeira", nome: "Primeiro passo", desc: "Termine sua primeira partida", icone: "🎮" },
    { id: "combo5", nome: "Pegando fogo", desc: "Faça um combo de 5", icone: "🔥" },
    { id: "combo8", nome: "Imparável", desc: "Faça um combo de 8", icone: "⚡" },
    { id: "gabarito", nome: "Gabaritou", desc: "Acerte todas no Clássico", icone: "🏆" },
    { id: "intocavel", nome: "Intocável", desc: "Termine o Clássico sem perder vida e sem poderes", icone: "🛡️" },
    { id: "sobrevivente", nome: "Sobrevivente", desc: "Acerte 15 no modo Sobrevivência", icone: "🧟" },
    { id: "relampago", nome: "Raio", desc: "Acerte 10 no modo Relâmpago", icone: "🌩️" },
    { id: "poliglota", nome: "Poliglota", desc: "Jogue com 4 linguagens diferentes", icone: "🌎" },
    { id: "mil", nome: "Milionário de pontos", desc: "Faça 2.000 pontos em uma partida", icone: "💎" },
    { id: "veterano", nome: "Veterano", desc: "Jogue 20 partidas", icone: "🎖️" },
  ];

  /** Devolve os ids das conquistas que a partida desbloqueia (considerando o histórico). */
  function avaliarConquistas(resultado, historico, jaTem) {
    var novas = [];
    var tem = function (id) {
      return jaTem.indexOf(id) !== -1 || novas.indexOf(id) !== -1;
    };
    var add = function (id, cond) {
      if (cond && !tem(id)) novas.push(id);
    };
    var todas = historico.concat([resultado]);
    var linguagens = {};
    todas.forEach(function (h) {
      if (h.linguagem !== "mista") linguagens[h.linguagem] = true;
    });
    var semPoder = !resultado.poderes.meio && !resultado.poderes.tempo && !resultado.poderes.pular;

    add("primeira", true);
    add("combo5", resultado.maxCombo >= 5);
    add("combo8", resultado.maxCombo >= 8);
    add("gabarito", resultado.modo === "classico" && resultado.motivo === "completo" && resultado.erros === 0 && resultado.pulos === 0);
    add("intocavel", resultado.modo === "classico" && resultado.motivo === "completo" && resultado.vidas === 3 && semPoder);
    add("sobrevivente", resultado.modo === "sobrevivencia" && resultado.acertos >= 15);
    add("relampago", resultado.modo === "relampago" && resultado.acertos >= 10);
    add("poliglota", Object.keys(linguagens).length >= 4);
    add("mil", resultado.pontos >= 2000);
    add("veterano", todas.length >= 20);
    return novas;
  }

  var Motor = {
    MODOS: MODOS,
    LINGUAGENS: LINGUAGENS,
    PODERES: PODERES,
    CONQUISTAS: CONQUISTAS,
    MIN_MS: MIN_MS,
    TOLERANCIA_MS: TOLERANCIA_MS,
    rngSemente: rngSemente,
    embaralhar: embaralhar,
    gerarSequencia: gerarSequencia,
    novoEstado: novoEstado,
    multiplicador: multiplicador,
    limiteDaPergunta: limiteDaPergunta,
    calcularPontos: calcularPontos,
    aplicarResposta: aplicarResposta,
    simular: simular,
    normalizarNome: normalizarNome,
    xpDaPartida: xpDaPartida,
    nivelPorXp: nivelPorXp,
    xpParaNivel: xpParaNivel,
    avaliarConquistas: avaliarConquistas,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = Motor;
  raiz.Motor = Motor;
})(typeof globalThis !== "undefined" ? globalThis : this);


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

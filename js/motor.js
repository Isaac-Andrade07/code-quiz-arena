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

// Interface do Code Quiz Arena: telas, timer, poderes, progressão e ranking.
(function () {
  "use strict";
  var M = window.Motor;
  var $ = function (id) { return document.getElementById(id); };

  var ICONES_LING = { javascript: "🟨", python: "🐍", sql: "🗄️", htmlcss: "🎨", mista: "🎲" };
  var INFO_MODO = {
    classico: { icone: "🎯", desc: "10 perguntas · 3 vidas · 20s" },
    sobrevivencia: { icone: "❤️", desc: "Sem fim · 3 vidas · 15s" },
    relampago: { icone: "⚡", desc: "60 segundos · sem vidas" },
  };
  var NOME_NIVEL = { 1: "Fácil", 2: "Médio", 3: "Difícil" };
  var CHAVE_PERFIL = "arena-perfil-v1";

  var banco = [];
  var escolha = { linguagem: "javascript", modo: "classico" };
  var jogo = null; // partida atual
  var timer = null;

  // ================= armazenamento local =================
  function perfilPadrao() {
    return { nome: "", xp: 0, partidas: 0, conquistas: [], historico: [], recordes: {}, ultLing: "javascript", ultModo: "classico" };
  }
  function lerPerfil() {
    try {
      var p = JSON.parse(localStorage.getItem(CHAVE_PERFIL));
      return p ? Object.assign(perfilPadrao(), p) : perfilPadrao();
    } catch (e) { return perfilPadrao(); }
  }
  function salvarPerfil(p) {
    try { localStorage.setItem(CHAVE_PERFIL, JSON.stringify(p)); } catch (e) { /* modo privado */ }
  }
  var perfil = lerPerfil();

  // ================= utilidades =================
  function esc(t) {
    var d = document.createElement("div");
    d.textContent = t == null ? "" : String(t);
    return d.innerHTML;
  }
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.add("mostrar");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove("mostrar"); }, 2800);
  }
  function mostrar(tela) {
    ["menu", "jogo", "fim", "ranking", "perfil", "como"].forEach(function (n) {
      $("tela-" + n).hidden = n !== tela;
    });
    if (tela !== "jogo") pararTimer();
    if (tela === "ranking") abrirRanking();
    if (tela === "perfil") desenharPerfil();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function atualizarChipNivel() {
    var nv = M.nivelPorXp(perfil.xp);
    var ini = M.xpParaNivel(nv), fim = M.xpParaNivel(nv + 1);
    $("chip-nivel").textContent = "Nv " + nv;
    $("chip-xp").style.width = Math.round(((perfil.xp - ini) / (fim - ini)) * 100) + "%";
  }

  // ================= menu =================
  function cartao(grupo, id, icone, titulo, sub) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "opcao-card" + (escolha[grupo] === id ? " ativo" : "");
    b.dataset.grupo = grupo;
    b.dataset.id = id;
    b.innerHTML = '<span class="icone">' + icone + "</span><b>" + esc(titulo) + "</b><small>" + esc(sub) + "</small>";
    b.addEventListener("click", function () {
      escolha[grupo] = id;
      document.querySelectorAll('.opcao-card[data-grupo="' + grupo + '"]').forEach(function (c) {
        c.classList.toggle("ativo", c.dataset.id === id);
      });
    });
    return b;
  }

  function montarMenu() {
    escolha.linguagem = perfil.ultLing;
    escolha.modo = perfil.ultModo;
    $("apelido").value = perfil.nome || "";
    var cont = function (l) { return banco.filter(function (p) { return l === "mista" || p.linguagem === l; }).length; };
    var ling = $("lista-linguagens");
    ling.innerHTML = "";
    Object.keys(M.LINGUAGENS).forEach(function (l) {
      ling.appendChild(cartao("linguagem", l, ICONES_LING[l], M.LINGUAGENS[l], cont(l) + " perguntas"));
    });
    var modos = $("lista-modos");
    modos.innerHTML = "";
    Object.keys(M.MODOS).forEach(function (m) {
      modos.appendChild(cartao("modo", m, INFO_MODO[m].icone, M.MODOS[m].nome, INFO_MODO[m].desc));
    });
    $("status-online").textContent = window.Api.online()
      ? "🟢 Ranking online ativo: sua pontuação vai para o ranking geral."
      : "⚪ Ranking online desligado: seus recordes ficam salvos só neste aparelho.";
  }

  $("form-jogo").addEventListener("submit", function (e) {
    e.preventDefault();
    var nome;
    try {
      nome = M.normalizarNome($("apelido").value);
    } catch (err) {
      $("erro-apelido").textContent = err.message;
      $("apelido").focus();
      return;
    }
    $("erro-apelido").textContent = "";
    perfil.nome = nome;
    perfil.ultLing = escolha.linguagem;
    perfil.ultModo = escolha.modo;
    salvarPerfil(perfil);
    iniciarPartida();
  });

  // ================= partida =================
  function iniciarPartida() {
    var btn = $("btn-jogar");
    btn.disabled = true;
    btn.textContent = "Preparando...";
    var modo = escolha.modo, ling = escolha.linguagem;

    var comecar = function (sessao, semente) {
      btn.disabled = false;
      btn.textContent = "▶ Jogar";
      var seq = M.gerarSequencia(banco, modo, ling, semente);
      jogo = {
        modo: modo, linguagem: ling, sessao: sessao, sequencia: seq,
        estado: M.novoEstado(modo, seq.length), respostas: [], indice: 0,
        poderAtual: null, respondida: false, inicioPartida: performance.now(), desistir: false,
      };
      mostrar("jogo");
      $("hud-relogio").hidden = modo !== "relampago";
      $("barra-tempo").parentElement.hidden = modo === "relampago";
      document.querySelector('.poder[data-poder="tempo"]').hidden = modo === "relampago";
      proximaPergunta();
    };

    if (window.Api.online()) {
      window.Api.iniciar(modo, ling).then(function (r) {
        comecar(r.sessao, r.semente);
      }).catch(function (err) {
        toast("Ranking indisponível (" + err.message + "). Jogando offline.");
        comecar(null, Math.floor(Math.random() * 4294967296));
      });
    } else {
      comecar(null, Math.floor(Math.random() * 4294967296));
    }
  }

  function desenharHud() {
    var e = jogo.estado;
    var vidas = $("hud-vidas");
    if (e.vidas === null) {
      vidas.textContent = "⚡";
    } else {
      var max = M.MODOS[jogo.modo].vidas, h = "";
      for (var i = 0; i < max; i++) h += '<span class="' + (i < e.vidas ? "" : "perdida") + '">❤️</span>';
      vidas.innerHTML = h;
    }
    $("hud-pontos").textContent = e.pontos;
    var total = jogo.modo === "classico" ? " de " + jogo.sequencia.length : "";
    $("hud-progresso").textContent = "Pergunta " + (jogo.respondida ? jogo.indice : jogo.indice + 1) + total;
    var combo = $("hud-combo");
    var mult = M.multiplicador(e.combo);
    combo.textContent = e.combo >= 2 ? "🔥 Combo " + e.combo + (mult > 1 ? " · x" + mult : "") : "";
    combo.classList.toggle("quente", mult > 1);
    document.querySelectorAll(".poder").forEach(function (b) {
      b.disabled = e.poderes[b.dataset.poder] || jogo.respondida || jogo.poderAtual !== null;
    });
  }

  function proximaPergunta() {
    if (jogo.estado.fim || jogo.indice >= jogo.sequencia.length) return finalizar();
    var p = jogo.sequencia[jogo.indice];
    jogo.poderAtual = null;
    jogo.respondida = false;
    // ordem visual das alternativas: embaralhada só na tela (o servidor recebe o índice original)
    jogo.ordem = M.embaralhar(p.opcoes.map(function (_, i) { return i; }), Math.random);

    $("hud-tag").textContent = ICONES_LING[p.linguagem] + " " + M.LINGUAGENS[p.linguagem];
    $("hud-nivel").textContent = "Nível: " + NOME_NIVEL[p.nivel];
    $("texto-pergunta").textContent = p.pergunta;
    var pre = $("codigo");
    pre.hidden = !p.codigo;
    pre.querySelector("code").textContent = p.codigo || "";
    var box = $("opcoes");
    box.innerHTML = "";
    jogo.ordem.forEach(function (orig, i) {
      var b = document.createElement("button");
      b.className = "opcao";
      b.dataset.orig = orig;
      b.disabled = true; // libera depois do tempo mínimo de leitura
      b.innerHTML = "<kbd>" + (i + 1) + "</kbd>" + esc(p.opcoes[orig]);
      b.addEventListener("click", function () { responder(orig); });
      box.appendChild(b);
    });
    $("feedback").textContent = "";
    $("feedback").className = "feedback";
    $("btn-proxima").hidden = true;
    desenharHud();

    jogo.inicioPergunta = performance.now();
    setTimeout(function () {
      if (!jogo || jogo.respondida) return;
      box.querySelectorAll(".opcao:not(.eliminada)").forEach(function (b) { b.disabled = false; });
    }, M.MIN_MS);
    iniciarTimer();
  }

  function pararTimer() { clearInterval(timer); timer = null; }

  function iniciarTimer() {
    pararTimer();
    var ultimoSeg = null;
    timer = setInterval(function () {
      if (!jogo || jogo.respondida) return;
      var ms = performance.now() - jogo.inicioPergunta;
      if (jogo.modo === "relampago") {
        var resta = M.MODOS.relampago.totalMs - jogo.estado.tempoTotalMs - ms;
        var seg = Math.max(0, Math.ceil(resta / 1000));
        var rel = $("hud-relogio");
        rel.textContent = "⏳ " + seg + "s";
        rel.classList.toggle("alerta", seg <= 10);
        if (seg <= 5 && seg !== ultimoSeg && seg > 0) window.Som.tique();
        ultimoSeg = seg;
        if (resta <= 0) { pararTimer(); finalizar(); }
        return;
      }
      var limite = M.limiteDaPergunta(jogo.modo, jogo.poderAtual);
      var frac = Math.max(0, 1 - ms / limite);
      var barra = $("barra-tempo");
      barra.style.width = frac * 100 + "%";
      barra.classList.toggle("alerta", frac < 0.25);
      var s = Math.ceil((limite - ms) / 1000);
      if (s <= 3 && s > 0 && s !== ultimoSeg) window.Som.tique();
      ultimoSeg = s;
      if (ms >= limite) registrar(null, limite);
    }, 100);
  }

  function responder(orig) {
    if (!jogo || jogo.respondida) return;
    var ms = performance.now() - jogo.inicioPergunta;
    if (ms < M.MIN_MS) return;
    registrar(orig, ms);
  }

  function registrar(escolhaOrig, ms, poder) {
    if (jogo.respondida) return;
    jogo.respondida = true;
    pararTimer();
    var p = jogo.sequencia[jogo.indice];
    var resp = { id: p.id, escolha: escolhaOrig, ms: Math.round(ms), poder: poder || jogo.poderAtual };
    var r;
    try {
      r = M.aplicarResposta(jogo.estado, p, resp);
    } catch (err) {
      toast("Erro: " + err.message);
      return finalizar();
    }
    jogo.estado = r.estado;
    jogo.respostas.push(resp);
    jogo.indice++;
    mostrarResultadoPergunta(p, escolhaOrig, r.evento);
  }

  function mostrarResultadoPergunta(p, escolhaOrig, ev) {
    document.querySelectorAll(".opcao").forEach(function (b) {
      b.disabled = true;
      var o = Number(b.dataset.orig);
      if (o === p.correta) b.classList.add("certa");
      else if (o === escolhaOrig) b.classList.add("errada");
    });
    var fb = $("feedback");
    var card = document.querySelector(".pergunta-card");
    if (ev.tipo === "acerto") {
      window.Som.acerto(jogo.estado.combo);
      fb.className = "feedback ok";
      fb.textContent = "✔ +" + ev.pontos + " pontos" + (ev.multiplicador > 1 ? " (combo x" + ev.multiplicador + ")" : "") + ". " + p.explicacao;
      var f = document.createElement("span");
      f.className = "pontos-flutuantes";
      f.textContent = "+" + ev.pontos;
      card.appendChild(f);
      setTimeout(function () { f.remove(); }, 900);
      var hp = $("hud-pontos").parentElement;
      hp.classList.remove("pulse"); void hp.offsetWidth; hp.classList.add("pulse");
    } else if (ev.tipo === "pulo") {
      fb.className = "feedback";
      fb.textContent = "⏭️ Pergunta pulada. Resposta: " + p.opcoes[p.correta] + ". " + p.explicacao;
    } else {
      window.Som.erro();
      card.classList.remove("tremer"); void card.offsetWidth; card.classList.add("tremer");
      fb.className = "feedback erro";
      fb.textContent = (ev.tipo === "tempo" ? "⏰ Tempo esgotado! " : "✘ Errou! ") + p.explicacao;
    }
    desenharHud();
    var btn = $("btn-proxima");
    var acabou = jogo.estado.fim || jogo.indice >= jogo.sequencia.length;
    // no Relâmpago o relógio não para: segue direto para a próxima
    if (jogo.modo === "relampago" && !acabou) {
      setTimeout(function () { if (jogo && !$("tela-jogo").hidden) proximaPergunta(); }, ev.tipo === "acerto" ? 450 : 900);
      return;
    }
    btn.textContent = acabou ? "Ver resultado 🏁" : "Próxima ➜";
    btn.hidden = false;
    btn.focus();
  }

  $("btn-proxima").addEventListener("click", function () { proximaPergunta(); });

  // ---------- poderes ----------
  function usarPoder(nome) {
    if (!jogo || jogo.respondida || jogo.poderAtual || jogo.estado.poderes[nome]) return;
    if (nome === "tempo" && jogo.modo === "relampago") return;
    window.Som.poder();
    if (nome === "pular") {
      var ms = Math.max(performance.now() - jogo.inicioPergunta, 0);
      jogo.poderAtual = "pular";
      return registrar(null, ms, "pular");
    }
    jogo.poderAtual = nome;
    if (nome === "meio") {
      var p = jogo.sequencia[jogo.indice];
      var erradas = Array.prototype.filter.call(document.querySelectorAll(".opcao"), function (b) {
        return Number(b.dataset.orig) !== p.correta;
      });
      M.embaralhar(erradas, Math.random).slice(0, Math.min(2, erradas.length - 1)).forEach(function (b) {
        b.classList.add("eliminada");
        b.disabled = true;
      });
      toast("✂️ 50/50: duas erradas eliminadas (essa vale metade)");
    }
    if (nome === "tempo") toast("⏱️ +10 segundos!");
    desenharHud();
  }
  document.querySelectorAll(".poder").forEach(function (b) {
    b.addEventListener("click", function () { usarPoder(b.dataset.poder); });
  });

  $("btn-desistir").addEventListener("click", function () {
    var b = $("btn-desistir");
    if (!jogo) return;
    if (!jogo.desistir) {
      jogo.desistir = true;
      b.textContent = "Clique de novo para confirmar (a partida não vai para o ranking)";
      setTimeout(function () { if (jogo) jogo.desistir = false; b.textContent = "Desistir da partida"; }, 3000);
      return;
    }
    b.textContent = "Desistir da partida";
    jogo = null;
    mostrar("menu");
  });

  document.addEventListener("keydown", function (e) {
    if ($("tela-jogo").hidden || !jogo) return;
    var k = e.key.toLowerCase();
    if (k === "enter" && !$("btn-proxima").hidden) { e.preventDefault(); return proximaPergunta(); }
    if (k === "q") return usarPoder("meio");
    if (k === "w") return usarPoder("tempo");
    if (k === "e") return usarPoder("pular");
    var n = parseInt(k, 10);
    if (n >= 1 && n <= 4) {
      var b = document.querySelectorAll(".opcao")[n - 1];
      if (b && !b.disabled) b.click();
    }
  });

  // ================= fim de partida =================
  function finalizar() {
    pararTimer();
    if (!jogo) return;
    var j = jogo;
    jogo = null;
    var e = j.estado;
    if (j.respostas.length === 0) { toast("Partida sem respostas."); return mostrar("menu"); }
    window.Som.fim();

    var resultado = {
      modo: j.modo, linguagem: j.linguagem, pontos: e.pontos, acertos: e.acertos, erros: e.erros, pulos: e.pulos,
      maxCombo: e.maxCombo, vidas: e.vidas, poderes: e.poderes, motivo: e.motivo || "tempo", data: Date.now(),
    };

    // progressão local
    var xp = M.xpDaPartida(resultado);
    var nivelAntes = M.nivelPorXp(perfil.xp);
    var novas = M.avaliarConquistas(resultado, perfil.historico, perfil.conquistas);
    perfil.xp += xp;
    perfil.partidas++;
    perfil.conquistas = perfil.conquistas.concat(novas);
    perfil.historico = perfil.historico.concat([resultado]).slice(-40);
    var chave = j.modo + "|" + j.linguagem;
    var recorde = !perfil.recordes[chave] || resultado.pontos > perfil.recordes[chave].pontos;
    if (recorde) perfil.recordes[chave] = { pontos: resultado.pontos, data: resultado.data, nome: perfil.nome };
    salvarPerfil(perfil);
    atualizarChipNivel();
    var nivelDepois = M.nivelPorXp(perfil.xp);

    // tela
    var pct = e.acertos / Math.max(1, j.respostas.length - e.pulos);
    var titulo = e.motivo === "sem_vidas" ? "Fim de jogo!" : e.motivo === "completo" ? "Partida completa!" : "Tempo esgotado!";
    $("fim-emoji").textContent = pct >= 0.9 ? "🏆" : pct >= 0.6 ? "🚀" : pct >= 0.3 ? "💪" : "📚";
    $("fim-titulo").textContent = titulo;
    $("fim-sub").textContent = M.MODOS[j.modo].nome + " · " + M.LINGUAGENS[j.linguagem] + (recorde ? " · 🎉 Novo recorde pessoal!" : "");
    $("fim-pontos").textContent = e.pontos;
    $("fim-acertos").textContent = e.acertos + "/" + j.respostas.length;
    $("fim-combo").textContent = e.maxCombo;
    $("fim-xp").textContent = "+" + xp + " XP" + (nivelDepois > nivelAntes ? " · ⬆️ Subiu para o nível " + nivelDepois + "!" : "");
    $("fim-conquistas").innerHTML = novas.map(function (id) {
      var c = M.CONQUISTAS.filter(function (x) { return x.id === id; })[0];
      return '<span class="selo">' + c.icone + " " + esc(c.nome) + "</span>";
    }).join("");
    if (novas.length) setTimeout(window.Som.conquista, 700);

    // revisão dos erros
    var erros = j.respostas.map(function (r, i) { return { r: r, p: j.sequencia[i] }; })
      .filter(function (x) { return x.r.poder !== "pular" && x.r.escolha !== x.p.correta; });
    $("fim-revisao-box").hidden = erros.length === 0;
    $("fim-revisao").innerHTML = erros.map(function (x) {
      return '<div class="item-revisao"><p><strong>' + esc(x.p.pergunta) + "</strong></p>" +
        (x.p.codigo ? "<pre><code>" + esc(x.p.codigo) + "</code></pre>" : "") +
        "<p>Sua resposta: " + (x.r.escolha === null ? "sem resposta" : esc(x.p.opcoes[x.r.escolha])) + "</p>" +
        '<p class="resp">Correta: ' + esc(x.p.opcoes[x.p.correta]) + "</p>" +
        '<p class="muted">' + esc(x.p.explicacao) + "</p></div>";
    }).join("");

    // envio para o ranking online
    var info = $("fim-online");
    if (j.sessao && window.Api.online()) {
      info.textContent = "📡 Enviando para o ranking...";
      window.Api.enviar(j.sessao, perfil.nome, j.respostas).then(function (r) {
        info.innerHTML = r.posicao
          ? "🏆 Você está em <b>#" + r.posicao + "</b> no ranking de " + esc(M.MODOS[j.modo].nome) + " · " + esc(M.LINGUAGENS[j.linguagem]) + "!"
          : "✅ Pontuação registrada no ranking online (" + r.pontos + " pts).";
      }).catch(function (err) {
        info.textContent = "⚠️ Não foi possível registrar no ranking: " + err.message;
      });
    } else {
      info.textContent = window.Api.online()
        ? "⚪ Partida offline: não entrou no ranking online."
        : "💾 Resultado salvo neste aparelho.";
    }
    mostrar("fim");
  }

  $("btn-de-novo").addEventListener("click", function () { iniciarPartida(); });

  // ================= ranking =================
  function montarFiltrosRanking() {
    $("rank-modo").innerHTML = Object.keys(M.MODOS).map(function (m) {
      return '<option value="' + m + '">' + INFO_MODO[m].icone + " " + M.MODOS[m].nome + "</option>";
    }).join("");
    $("rank-ling").innerHTML = Object.keys(M.LINGUAGENS).map(function (l) {
      return '<option value="' + l + '">' + ICONES_LING[l] + " " + M.LINGUAGENS[l] + "</option>";
    }).join("");
    $("rank-modo").addEventListener("change", carregarRanking);
    $("rank-ling").addEventListener("change", carregarRanking);
  }

  function abrirRanking() {
    $("rank-modo").value = escolha.modo;
    $("rank-ling").value = escolha.linguagem;
    carregarRanking();
  }

  function carregarRanking() {
    var modo = $("rank-modo").value, ling = $("rank-ling").value;
    var lista = $("rank-lista"), status = $("rank-status");
    // recordes locais
    var loc = perfil.historico.filter(function (h) { return h.modo === modo && h.linguagem === ling; })
      .sort(function (a, b) { return b.pontos - a.pontos; }).slice(0, 5);
    $("rank-local").innerHTML = loc.length ? loc.map(function (h) {
      return '<li><span class="nome">' + new Date(h.data).toLocaleDateString("pt-BR") + '</span><span class="det">' + h.acertos + " acertos</span><span class=\"pts\">" + h.pontos + "</span></li>";
    }).join("") : '<li class="vazio muted">Você ainda não jogou esse modo.</li>';

    if (!window.Api.online()) {
      status.textContent = "Ranking online desligado.";
      lista.innerHTML = "";
      return;
    }
    status.textContent = "Carregando...";
    lista.innerHTML = "";
    window.Api.ranking(modo, ling).then(function (r) {
      if ($("rank-modo").value !== modo || $("rank-ling").value !== ling) return;
      status.textContent = r.partidas + " partidas registradas neste modo · melhor resultado de cada jogador";
      lista.innerHTML = r.top.length ? r.top.map(function (x) {
        var voce = perfil.nome && x.nome.toLowerCase() === perfil.nome.toLowerCase();
        return '<li class="' + (voce ? "voce" : "") + '"><span class="nome">' + esc(x.nome) + (voce ? " (você)" : "") +
          '</span><span class="det">' + x.acertos + " ✔ · combo " + x.combo + '</span><span class="pts">' + x.pontos + "</span></li>";
      }).join("") : '<li class="vazio muted">Ninguém jogou ainda. Seja o primeiro!</li>';
    }).catch(function (err) {
      status.textContent = "Não foi possível carregar o ranking: " + err.message;
    });
  }

  // ================= perfil =================
  function desenharPerfil() {
    var nv = M.nivelPorXp(perfil.xp);
    var ini = M.xpParaNivel(nv), fim = M.xpParaNivel(nv + 1);
    $("perfil-nivel").textContent = nv;
    $("perfil-xp-texto").textContent = (perfil.nome || "Jogador") + " · " + perfil.xp + " XP (faltam " + (fim - perfil.xp) + " para o nível " + (nv + 1) + ")";
    $("perfil-xp-barra").style.width = Math.round(((perfil.xp - ini) / (fim - ini)) * 100) + "%";
    var acertos = perfil.historico.reduce(function (s, h) { return s + h.acertos; }, 0);
    $("perfil-stats").textContent = perfil.partidas + " partidas · " + acertos + " acertos nas últimas " + perfil.historico.length;
    $("perfil-conquistas").innerHTML = M.CONQUISTAS.map(function (c) {
      var tem = perfil.conquistas.indexOf(c.id) !== -1;
      return '<div class="conquista' + (tem ? "" : " bloqueada") + '"><div class="ic">' + c.icone + "</div><b>" + esc(c.nome) + "</b><small>" + esc(c.desc) + "</small></div>";
    }).join("");
    $("perfil-historico").innerHTML = perfil.historico.slice(-10).reverse().map(function (h) {
      return "<li><span>" + ICONES_LING[h.linguagem] + " " + M.MODOS[h.modo].nome + " · " + new Date(h.data).toLocaleDateString("pt-BR") + "</span><b>" + h.pontos + " pts</b></li>";
    }).join("") || '<li class="muted">Nenhuma partida ainda.</li>';
  }

  // ================= navegação e início =================
  document.querySelectorAll("[data-ir]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (jogo && !$("tela-jogo").hidden) return toast("Termine ou desista da partida antes.");
      mostrar(b.dataset.ir);
    });
  });
  $("btn-som").addEventListener("click", function () {
    $("btn-som").textContent = window.Som.alternar() ? "🔊" : "🔇";
  });
  $("btn-som").textContent = window.Som.ligado() ? "🔊" : "🔇";

  fetch("data/perguntas.json")
    .then(function (r) { return r.json(); })
    .then(function (dados) {
      banco = dados;
      montarMenu();
      montarFiltrosRanking();
      atualizarChipNivel();
    })
    .catch(function () {
      $("status-online").textContent = "❌ Não foi possível carregar as perguntas. Recarregue a página.";
    });
})();

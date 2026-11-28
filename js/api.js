// Comunicação com o servidor de ranking. Nunca trava o jogo: se a rede falhar, segue offline.
(function () {
  "use strict";
  var TIMEOUT_MS = 12000;

  function online() {
    return Boolean(window.CONFIG && window.CONFIG.API_URL);
  }

  function comTimeout(promessa) {
    return Promise.race([
      promessa,
      new Promise(function (_, rej) {
        setTimeout(function () { rej(new Error("O servidor demorou para responder")); }, TIMEOUT_MS);
      }),
    ]);
  }

  // POST com text/plain evita o "preflight" de CORS, que o Apps Script não suporta
  function post(dados) {
    return comTimeout(
      fetch(window.CONFIG.API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(dados),
      }).then(function (r) { return r.json(); })
    ).then(function (j) {
      if (!j.ok) throw new Error(j.erro || "Erro no servidor");
      return j;
    });
  }

  function get(params) {
    var qs = Object.keys(params).map(function (k) {
      return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]);
    }).join("&");
    return comTimeout(fetch(window.CONFIG.API_URL + "?" + qs).then(function (r) { return r.json(); })).then(function (j) {
      if (!j.ok) throw new Error(j.erro || "Erro no servidor");
      return j;
    });
  }

  window.Api = {
    online: online,
    iniciar: function (modo, linguagem) { return post({ acao: "iniciar", modo: modo, linguagem: linguagem }); },
    enviar: function (sessao, nome, respostas) { return post({ acao: "enviar", sessao: sessao, nome: nome, respostas: respostas }); },
    ranking: function (modo, linguagem) { return get({ acao: "ranking", modo: modo, linguagem: linguagem }); },
  };
})();

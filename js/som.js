// Efeitos sonoros gerados na hora (Web Audio), sem arquivos de áudio.
(function () {
  "use strict";
  var ctx = null;
  var CHAVE = "arena-som";
  var ligado = true;
  try { ligado = localStorage.getItem(CHAVE) !== "0"; } catch (e) { /* sem storage */ }

  function tom(freq, duracao, tipo, atraso, volume) {
    if (!ligado) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      var t = ctx.currentTime + (atraso || 0);
      var osc = ctx.createOscillator();
      var ganho = ctx.createGain();
      osc.type = tipo || "sine";
      osc.frequency.setValueAtTime(freq, t);
      ganho.gain.setValueAtTime(volume || 0.08, t);
      ganho.gain.exponentialRampToValueAtTime(0.0001, t + duracao);
      osc.connect(ganho).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + duracao);
    } catch (e) { /* navegador sem áudio */ }
  }

  window.Som = {
    ligado: function () { return ligado; },
    alternar: function () {
      ligado = !ligado;
      try { localStorage.setItem(CHAVE, ligado ? "1" : "0"); } catch (e) { /* ok */ }
      return ligado;
    },
    acerto: function (combo) {
      var base = 520 + Math.min(combo, 10) * 40;
      tom(base, 0.12, "triangle");
      tom(base * 1.5, 0.15, "triangle", 0.08);
    },
    erro: function () { tom(180, 0.25, "sawtooth", 0, 0.05); },
    tique: function () { tom(900, 0.04, "square", 0, 0.03); },
    poder: function () { tom(660, 0.1, "sine"); tom(990, 0.12, "sine", 0.06); },
    fim: function () { [523, 659, 784, 1046].forEach(function (f, i) { tom(f, 0.18, "triangle", i * 0.12); }); },
    conquista: function () { [784, 988, 1175].forEach(function (f, i) { tom(f, 0.2, "sine", i * 0.1, 0.07); }); },
  };
})();

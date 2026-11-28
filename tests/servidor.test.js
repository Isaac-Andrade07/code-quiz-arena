// Testa o servidor do ranking simulando os serviços do Google (cache, planilha, lock...).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Motor = require("../js/motor.js");
const { criarServidor } = require("../apps-script/servidor.js");

const TEXTO_BANCO = fs.readFileSync(path.join(__dirname, "../data/perguntas.json"), "utf8");
const BANCO = JSON.parse(TEXTO_BANCO);

function ambiente() {
  const mem = new Map();
  const linhas = [];
  let relogio = 1_000_000;
  let n = 0;
  const srv = criarServidor({
    Motor,
    cache: { get: (k) => (mem.has(k) ? mem.get(k) : null), put: (k, v) => mem.set(k, String(v)), remove: (k) => mem.delete(k) },
    agora: () => relogio,
    aleatorio: () => 0.42,
    uuid: () => "sessao-" + ++n,
    buscarPerguntas: () => TEXTO_BANCO,
    travar: (fn) => fn(),
    gravar: (l) => linhas.push(l),
    ler: () => linhas,
  });
  return { srv, linhas, avancar: (ms) => (relogio += ms) };
}

function jogarPerfeito(amb, modo, ling, nome, msPorPergunta = 2000) {
  const ini = amb.srv.tratar("iniciar", { modo, linguagem: ling });
  assert.equal(ini.ok, true, ini.erro);
  const seq = Motor.gerarSequencia(BANCO, modo, ling, ini.semente);
  const n = modo === "classico" ? seq.length : 5;
  const respostas = seq.slice(0, n).map((p) => ({ id: p.id, escolha: p.correta, ms: msPorPergunta, poder: null }));
  amb.avancar(n * msPorPergunta + 500);
  return { ini, seq, respostas, envio: () => amb.srv.tratar("enviar", { sessao: ini.sessao, nome, respostas }) };
}

test("partida legítima é gravada com pontos recalculados pelo servidor", () => {
  const amb = ambiente();
  const j = jogarPerfeito(amb, "classico", "python", "Isaac");
  const r = j.envio();
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.posicao, 1);
  const esperado = Motor.simular(j.seq, "classico", j.respostas).pontos;
  assert.equal(r.pontos, esperado);
  assert.equal(amb.linhas.length, 1);
  assert.equal(amb.linhas[0][1], "Isaac");
  assert.equal(amb.linhas[0][4], esperado);
});

test("TRAVA: pontos enviados pelo navegador são ignorados", () => {
  const amb = ambiente();
  const j = jogarPerfeito(amb, "classico", "sql", "Ana");
  const r = amb.srv.tratar("enviar", { sessao: j.ini.sessao, nome: "Ana", respostas: j.respostas, pontos: 999999 });
  assert.equal(r.ok, true);
  assert.ok(r.pontos < 5000);
});

test("TRAVA: a mesma sessão não pode ser enviada duas vezes", () => {
  const amb = ambiente();
  const j = jogarPerfeito(amb, "classico", "python", "Bia");
  assert.equal(j.envio().ok, true);
  const de_novo = j.envio();
  assert.equal(de_novo.ok, false);
  assert.match(de_novo.erro, /já foi enviada/);
});

test("TRAVA: sessão inventada é recusada", () => {
  const amb = ambiente();
  const r = amb.srv.tratar("enviar", { sessao: "fake", nome: "Hacker", respostas: [] });
  assert.equal(r.ok, false);
  assert.match(r.erro, /Sessão/);
});

test("TRAVA: responder mais rápido que o relógio real do servidor é recusado", () => {
  const amb = ambiente();
  const ini = amb.srv.tratar("iniciar", { modo: "classico", linguagem: "javascript" });
  const seq = Motor.gerarSequencia(BANCO, "classico", "javascript", ini.semente);
  const respostas = seq.map((p) => ({ id: p.id, escolha: p.correta, ms: 5000, poder: null }));
  amb.avancar(3000); // 10 respostas de 5s em apenas 3s de relógio real? impossível
  const r = amb.srv.tratar("enviar", { sessao: ini.sessao, nome: "Flash", respostas });
  assert.equal(r.ok, false);
  assert.match(r.erro, /inconsistente/);
});

test("TRAVA: respostas de outra partida (outra semente) são recusadas", () => {
  const amb = ambiente();
  const ini = amb.srv.tratar("iniciar", { modo: "classico", linguagem: "mista" });
  const outra = Motor.gerarSequencia(BANCO, "classico", "mista", ini.semente + 1);
  const respostas = outra.map((p) => ({ id: p.id, escolha: p.correta, ms: 2000, poder: null }));
  amb.avancar(30000);
  const r = amb.srv.tratar("enviar", { sessao: ini.sessao, nome: "Copiao", respostas });
  assert.equal(r.ok, false);
});

test("TRAVA: apelido ofensivo e limite de envios por apelido", () => {
  const amb = ambiente();
  const j = jogarPerfeito(amb, "classico", "python", "x");
  const r = amb.srv.tratar("enviar", { sessao: j.ini.sessao, nome: "seu merda", respostas: j.respostas });
  assert.equal(r.ok, false);
  for (let i = 0; i < 5; i++) assert.equal(jogarPerfeito(amb, "classico", "python", "Spam").envio().ok, true);
  const sexto = jogarPerfeito(amb, "classico", "python", "Spam").envio();
  assert.equal(sexto.ok, false);
  assert.match(sexto.erro, /Muitos envios/);
});

test("ranking mostra o melhor resultado de cada apelido, filtrado por modo e linguagem", () => {
  const amb = ambiente();
  jogarPerfeito(amb, "classico", "python", "Lia", 15000).envio(); // pontua menos (lento)
  jogarPerfeito(amb, "classico", "python", "Lia", 1000).envio(); // pontua mais
  jogarPerfeito(amb, "classico", "python", "Rui", 8000).envio();
  jogarPerfeito(amb, "classico", "sql", "Zeca", 1000).envio();
  const r = amb.srv.tratar("ranking", { modo: "classico", linguagem: "python" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.top.map((x) => x.nome), ["Lia", "Rui"]);
  assert.equal(r.partidas, 3); // partidas deste modo + linguagem
  assert.ok(r.top[0].pontos > r.top[1].pontos);
});

test("ações e filtros inválidos retornam erro sem quebrar", () => {
  const amb = ambiente();
  assert.equal(amb.srv.tratar("apagarTudo", {}).ok, false);
  assert.equal(amb.srv.tratar("iniciar", { modo: "x", linguagem: "python" }).ok, false);
  assert.equal(amb.srv.tratar("ranking", { modo: "classico", linguagem: "cobol" }).ok, false);
});

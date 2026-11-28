const { test } = require("node:test");
const assert = require("node:assert/strict");
const M = require("../js/motor.js");
const BANCO = require("../data/perguntas.json");

const certa = (p, ms = 2000, poder = null) => ({ id: p.id, escolha: p.correta, ms, poder });
const errada = (p, ms = 2000) => ({ id: p.id, escolha: (p.correta + 1) % p.opcoes.length, ms, poder: null });

test("a mesma semente gera sempre a mesma sequência (cliente = servidor)", () => {
  const a = M.gerarSequencia(BANCO, "classico", "mista", 12345).map((p) => p.id);
  const b = M.gerarSequencia(BANCO, "classico", "mista", 12345).map((p) => p.id);
  const c = M.gerarSequencia(BANCO, "classico", "mista", 999).map((p) => p.id);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test("clássico: 10 perguntas da linguagem escolhida, em dificuldade crescente", () => {
  const seq = M.gerarSequencia(BANCO, "classico", "python", 7);
  assert.equal(seq.length, 10);
  assert.ok(seq.every((p) => p.linguagem === "python"));
  for (let i = 1; i < seq.length; i++) assert.ok(seq[i].nivel >= seq[i - 1].nivel);
});

test("sobrevivência usa todas as perguntas; mista mistura linguagens", () => {
  const seq = M.gerarSequencia(BANCO, "sobrevivencia", "sql", 1);
  assert.equal(seq.length, BANCO.filter((p) => p.linguagem === "sql").length);
  const mista = new Set(M.gerarSequencia(BANCO, "relampago", "mista", 3).map((p) => p.linguagem));
  assert.ok(mista.size >= 4);
});

test("modo ou linguagem inválidos são recusados", () => {
  assert.throws(() => M.gerarSequencia(BANCO, "hack", "python", 1));
  assert.throws(() => M.gerarSequencia(BANCO, "classico", "cobol", 1));
});

test("pontuação: base por nível, bônus de velocidade e multiplicador de combo", () => {
  const p1 = { nivel: 1 }, p3 = { nivel: 3 };
  assert.equal(M.calcularPontos("classico", p1, 0, 1, null), 150); // 100 + 50 de bônus
  assert.equal(M.calcularPontos("classico", p1, 20000, 1, null), 100);
  assert.equal(M.calcularPontos("classico", p3, 20000, 5, null), 400); // 200 x2
  assert.equal(M.calcularPontos("classico", p1, 20000, 8, "meio"), 150); // 50 x3
  assert.equal(M.multiplicador(2), 1);
  assert.equal(M.multiplicador(3), 1.5);
  assert.equal(M.multiplicador(5), 2);
  assert.equal(M.multiplicador(8), 3);
});

test("clássico perfeito termina 'completo' com 3 vidas e combo 10", () => {
  const seq = M.gerarSequencia(BANCO, "classico", "javascript", 42);
  const e = M.simular(seq, "classico", seq.map((p) => certa(p)));
  assert.equal(e.fim, true);
  assert.equal(e.motivo, "completo");
  assert.equal(e.vidas, 3);
  assert.equal(e.acertos, 10);
  assert.equal(e.maxCombo, 10);
});

test("três erros acabam com as vidas e encerram a partida", () => {
  const seq = M.gerarSequencia(BANCO, "classico", "sql", 5);
  const resp = [certa(seq[0]), errada(seq[1]), errada(seq[2]), errada(seq[3])];
  const e = M.simular(seq, "classico", resp);
  assert.equal(e.vidas, 0);
  assert.equal(e.motivo, "sem_vidas");
  assert.throws(() => M.simular(seq, "classico", resp.concat([certa(seq[4])])), /fim/);
});

test("erro zera o combo; pular não tira vida nem zera combo", () => {
  const seq = M.gerarSequencia(BANCO, "sobrevivencia", "htmlcss", 9);
  let e = M.novoEstado("sobrevivencia", seq.length);
  e = M.aplicarResposta(e, seq[0], certa(seq[0])).estado;
  e = M.aplicarResposta(e, seq[1], certa(seq[1])).estado;
  e = M.aplicarResposta(e, seq[2], { id: seq[2].id, escolha: null, ms: 100, poder: "pular" }).estado;
  assert.equal(e.combo, 2);
  assert.equal(e.vidas, 3);
  e = M.aplicarResposta(e, seq[3], errada(seq[3])).estado;
  assert.equal(e.combo, 0);
  assert.equal(e.vidas, 2);
});

test("TRAVAS: resposta rápida demais, tempo acima do limite e escolha inválida", () => {
  const seq = M.gerarSequencia(BANCO, "classico", "python", 1);
  const e = M.novoEstado("classico", seq.length);
  assert.throws(() => M.aplicarResposta(e, seq[0], certa(seq[0], 100)), /rápida/);
  assert.throws(() => M.aplicarResposta(e, seq[0], certa(seq[0], 60000)), /limite/);
  assert.throws(() => M.aplicarResposta(e, seq[0], { id: seq[0].id, escolha: 9, ms: 2000 }), /Escolha/);
  assert.throws(() => M.aplicarResposta(e, seq[0], { id: seq[0].id, escolha: 0, ms: "abc" }), /Tempo/);
});

test("TRAVAS: cada poder só uma vez; +10s indisponível no Relâmpago", () => {
  const seq = M.gerarSequencia(BANCO, "classico", "python", 2);
  let e = M.novoEstado("classico", seq.length);
  e = M.aplicarResposta(e, seq[0], certa(seq[0], 2000, "meio")).estado;
  assert.throws(() => M.aplicarResposta(e, seq[1], certa(seq[1], 2000, "meio")), /já usado/);
  assert.throws(() => M.aplicarResposta(e, seq[1], certa(seq[1], 2000, "foguete")), /inválido/);
  const r = M.novoEstado("relampago", 10);
  assert.throws(() => M.aplicarResposta(r, seq[0], certa(seq[0], 2000, "tempo")), /Relâmpago/);
});

test("+10s aumenta o limite da pergunta", () => {
  const seq = M.gerarSequencia(BANCO, "classico", "python", 2);
  const e = M.novoEstado("classico", seq.length);
  assert.throws(() => M.aplicarResposta(e, seq[0], certa(seq[0], 25000)), /limite/);
  const ok = M.aplicarResposta(e, seq[0], certa(seq[0], 25000, "tempo"));
  assert.equal(ok.evento.tipo, "acerto");
});

test("passar do tempo conta como erro (tempo esgotado)", () => {
  const seq = M.gerarSequencia(BANCO, "classico", "python", 2);
  const r = M.aplicarResposta(M.novoEstado("classico", 10), seq[0], certa(seq[0], 20000));
  assert.equal(r.evento.tipo, "tempo");
  assert.equal(r.estado.vidas, 2);
});

test("TRAVAS: perguntas fora de ordem ou partida incompleta são recusadas", () => {
  const seq = M.gerarSequencia(BANCO, "classico", "javascript", 8);
  const fora = seq.map((p) => certa(p)).reverse();
  assert.throws(() => M.simular(seq, "classico", fora), /ordem/);
  assert.throws(() => M.simular(seq, "classico", seq.slice(0, 4).map((p) => certa(p))), /incompleta/);
});

test("Relâmpago: sem vidas, termina ao bater 60s e recusa passar do total", () => {
  const seq = M.gerarSequencia(BANCO, "relampago", "mista", 4);
  let e = M.novoEstado("relampago", seq.length);
  assert.equal(e.vidas, null);
  for (let i = 0; i < 6; i++) e = M.aplicarResposta(e, seq[i], errada(seq[i], 10000)).estado;
  assert.equal(e.fim, true);
  assert.equal(e.motivo, "tempo");
  const quase = M.novoEstado("relampago", seq.length);
  let q = quase;
  for (let i = 0; i < 5; i++) q = M.aplicarResposta(q, seq[i], certa(seq[i], 11000)).estado;
  assert.throws(() => M.aplicarResposta(q, seq[5], certa(seq[5], 9000)), /total/);
});

test("apelido: limpa, limita e bloqueia palavrões", () => {
  assert.equal(M.normalizarNome("  Isaac   <b>Dev</b> "), "Isaac bDev/b");
  assert.equal(M.normalizarNome("x".repeat(40)).length, 16);
  assert.throws(() => M.normalizarNome("a"), /curto/);
  assert.throws(() => M.normalizarNome("seu merda"), /permitido/);
});

test("XP, níveis e conquistas", () => {
  assert.equal(M.nivelPorXp(0), 1);
  assert.equal(M.nivelPorXp(50), 2);
  assert.equal(M.nivelPorXp(200), 3);
  const res = { modo: "classico", linguagem: "python", pontos: 2100, acertos: 10, erros: 0, pulos: 0, maxCombo: 10, vidas: 3, motivo: "completo", poderes: { meio: false, tempo: false, pular: false } };
  const novas = M.avaliarConquistas(res, [], []);
  for (const id of ["primeira", "combo5", "combo8", "gabarito", "intocavel", "mil"]) assert.ok(novas.includes(id), id);
  assert.deepEqual(M.avaliarConquistas(res, [], novas), []);
  const hist = ["javascript", "sql", "htmlcss"].map((l) => ({ ...res, linguagem: l }));
  assert.ok(M.avaliarConquistas(res, hist, novas).includes("poliglota"));
});

const { test } = require("node:test");
const assert = require("node:assert/strict");
const M = require("../js/motor.js");
const BANCO = require("../data/perguntas.json");

test("banco de perguntas é válido", () => {
  const ids = new Set();
  for (const p of BANCO) {
    assert.ok(!ids.has(p.id), "id repetido: " + p.id);
    ids.add(p.id);
    assert.ok(M.LINGUAGENS[p.linguagem] && p.linguagem !== "mista", p.id);
    assert.ok([1, 2, 3].includes(p.nivel), p.id);
    assert.ok(p.pergunta.length > 5, p.id);
    assert.equal(p.opcoes.length, 4, p.id);
    assert.equal(new Set(p.opcoes).size, 4, "opções repetidas em " + p.id);
    assert.ok(Number.isInteger(p.correta) && p.correta >= 0 && p.correta < 4, p.id);
    assert.ok(p.explicacao.length > 15, p.id);
  }
});

test("toda linguagem tem perguntas suficientes para o modo Clássico e dos 3 níveis", () => {
  for (const l of Object.keys(M.LINGUAGENS).filter((l) => l !== "mista")) {
    const qs = BANCO.filter((p) => p.linguagem === l);
    assert.ok(qs.length >= 10, l);
    for (const n of [1, 2, 3]) assert.ok(qs.some((p) => p.nivel === n), l + " nível " + n);
  }
});

test("nenhuma pergunta depende da anterior (as perguntas são sorteadas)", () => {
  for (const p of BANCO) assert.doesNotMatch(p.pergunta, /^E (agora|aqui|este|com|o |a )/i, p.id);
});

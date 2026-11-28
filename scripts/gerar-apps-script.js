// Junta motor.js + servidor.js em um único arquivo para colar no Google Apps Script.
// Uso: npm run build:apps-script  → gera apps-script/Codigo.gs
const fs = require("node:fs");
const path = require("node:path");

const raiz = path.join(__dirname, "..");
const motor = fs.readFileSync(path.join(raiz, "js/motor.js"), "utf8");
const servidor = fs.readFileSync(path.join(raiz, "apps-script/servidor.js"), "utf8");

const saida =
  "// ARQUIVO GERADO por scripts/gerar-apps-script.js. Não edite aqui.\n" +
  "// Cole este conteúdo inteiro no editor do Google Apps Script (Código.gs).\n\n" +
  motor + "\n\n" + servidor;

fs.writeFileSync(path.join(raiz, "apps-script/Codigo.gs"), saida);
console.log("apps-script/Codigo.gs gerado (" + saida.length + " caracteres)");

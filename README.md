# </> Code Quiz Arena

![Testes](https://github.com/isaac-andrade07/code-quiz-arena/actions/workflows/testes.yml/badge.svg)

Jogo de perguntas de programação para iniciantes, com **ranking online**, vidas, combo, poderes, XP e conquistas.
Junta meus quizzes de JavaScript e Python e adiciona **SQL** e **HTML & CSS**.

🎮 **Jogue aqui:** https://isaac-andrade07.github.io/code-quiz-arena

## ✨ Como funciona o jogo

| | |
|---|---|
| 🌐 **Linguagens** | JavaScript, Python, SQL, HTML & CSS ou Mista. São 70 perguntas em 3 níveis de dificuldade |
| 🎯 **Clássico** | 10 perguntas, 3 vidas e 20s por pergunta, com a dificuldade subindo |
| ❤️ **Sobrevivência** | Perguntas até acabarem as 3 vidas (15s cada) |
| ⚡ **Relâmpago** | 60 segundos para acertar o máximo possível |
| 🔥 **Combo** | 3 seguidas dão x1,5, 5 dão x2 e 8 dão x3 |
| ✂️⏱️⏭️ **Poderes** | 50/50, +10 segundos e Pular (1 de cada por partida) |
| 🎖️ **Progressão** | XP, níveis, 10 conquistas e histórico de partidas |
| 🏆 **Ranking online** | Top 10 por modo e linguagem, salvo em uma planilha do Google |

Também tem explicação depois de cada resposta, revisão dos erros, efeitos sonoros, atalhos de teclado (1 a 4, Enter, Q, W e E) e layout para celular.

## 🛡️ Ranking à prova de trapaça

O navegador **não manda a pontuação**. Ele manda só as respostas, e o servidor refaz a partida inteira:

1. A partida começa no servidor, que cria uma **sessão** e uma **semente** aleatória.
2. A semente define quais perguntas caem. O servidor gera a mesma sequência e confere a ordem.
3. Os **pontos são recalculados no servidor** com o mesmo motor do jogo (`js/motor.js`).
4. Há tempo mínimo e máximo por resposta, e o total é comparado com o **relógio real** do servidor.
5. Cada sessão vale **1 envio** e expira em 1 hora. Cada poder só pode ser usado 1 vez.
6. O apelido passa por filtro de tamanho, caracteres e palavras proibidas.
7. Há limite de envios por apelido e de partidas por minuto.
8. O `LockService` evita gravações simultâneas na planilha.

Todas essas travas têm testes automatizados em `tests/servidor.test.js`.

## 🧱 Arquitetura

```
GitHub Pages (front-end)                Google Apps Script (back-end)
┌──────────────────────────┐   POST    ┌──────────────────────────────┐
│ index.html + css         │ ────────▶ │ doPost: iniciar / enviar     │
│ js/app.js   (interface)  │           │ doGet:  ranking              │
│ js/motor.js (regras) ◀───┼── mesmo ──┼▶ motor.js (recalcula pontos) │
│ data/perguntas.json      │  código   │ Google Planilhas (histórico) │
└──────────────────────────┘           └──────────────────────────────┘
```

```
├── index.html
├── css/style.css
├── data/perguntas.json        # banco de perguntas (fonte única para o site e o servidor)
├── js/
│   ├── motor.js               # regras puras: sorteio, pontos, combo, vidas, travas, XP, conquistas
│   ├── app.js                 # telas, timer, poderes, ranking, perfil
│   ├── api.js                 # comunicação com o servidor (com timeout e modo offline)
│   ├── som.js                 # efeitos sonoros com Web Audio
│   └── config.js              # URL do servidor de ranking
├── apps-script/
│   ├── servidor.js            # back-end do ranking (testável no Node)
│   └── Codigo.gs              # motor.js + servidor.js prontos para colar no Apps Script
├── scripts/gerar-apps-script.js
└── tests/                     # node:test: motor, servidor e banco de perguntas
```

## ▶️ Rodar localmente

```bash
git clone https://github.com/isaac-andrade07/code-quiz-arena.git
cd code-quiz-arena
npx serve .        # ou: python -m http.server
npm test           # 28 testes
```

Sem `API_URL` em `js/config.js`, o jogo funciona offline, com recordes salvos no navegador.

## 🗄️ Publicar o seu próprio ranking

1. Crie uma planilha no Google Sheets e abra **Extensões → Apps Script**.
2. Rode `npm run build:apps-script` e cole o conteúdo de `apps-script/Codigo.gs`.
3. Ajuste `URL_PERGUNTAS` no topo do arquivo e rode a função `configurar` uma vez (para autorizar).
4. Vá em **Implantar → Nova implantação → App da Web**, com *Executar como: eu* e *Quem pode acessar: qualquer pessoa*.
5. Cole a URL gerada em `js/config.js`.

Cada partida vira uma linha na aba **Partidas**, com data, apelido, modo, linguagem, pontos, acertos, combo e duração.

## 🛠️ Tecnologias

HTML, CSS e JavaScript puro · Google Apps Script e Google Sheets · Node.js (`node:test`) · GitHub Actions · GitHub Pages

## 👨‍💻 Autor

**Isaac Andrade**, estudante de Análise e Desenvolvimento de Sistemas.
[LinkedIn](https://www.linkedin.com/in/isaac-raphael-oliveira-andrade-784928313) · [GitHub](https://github.com/isaac-andrade07)

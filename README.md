# Timer

Timer de turno para jogos de mesa: cada toque na tela volta a contagem ao tempo máximo.

**https://timer.yansz.dev**

## Instalar no celular

- **iPhone (Safari):** abra o link, toque em Compartilhar e depois em **Adicionar à Tela de Início**.
- **Android (Chrome):** abra o link, toque no menu ⋮ e depois em **Instalar app** (ou **Adicionar à tela inicial**).

Depois da primeira visita, funciona sem internet.

> No iPhone, a chave de silencioso também silencia o timer.

## Rodar localmente

HTML, CSS e JS puros, sem build e sem dependências:

```sh
python3 -m http.server -d site 8000
```

Abra http://localhost:8000. O service worker só funciona em `localhost` ou HTTPS.

## Arquitetura

Tudo o que é publicado fica em `site/`. O resto do repositório (README e workflow) não vai para o ar.

```
site/
├── index.html            estrutura da página e ordem dos scripts
├── style.css             visual (Material 3): cores por estado, componentes, folhas
├── locales/
│   ├── en.js             textos em inglês
│   └── pt-BR.js          textos em português
├── sheets.js             folhas inferiores: mola, arrastar para fechar, scrim
├── app.js                lógica do app: timer, sons, modos, mudo, idioma
├── sw.js                 service worker (offline e atualização)
├── manifest.webmanifest  dados de instalação do PWA
├── og.png                imagem da prévia do link
└── icons/                ícones do app (normal, maskable e iPhone)
.github/workflows/deploy.yml   publica site/ no GitHub Pages
```

Os scripts são clássicos (sem `import`) e carregam nesta ordem: `locales/*.js` preenche `window.LOCALES`, `sheets.js` expõe `Sheets` e `app.js` usa os dois.

### Fluxo de dados

- **Estado salvo** (`state` em `app.js`): `{ modes, current, muted, language }`. Fica em `localStorage` na chave `timer`, com `v: 1` para versionar o formato. Na leitura, cada campo é validado; dado inválido ou armazenamento indisponível cai no padrão.
- **Estado da contagem** (só em memória): `phase` (`idle`, `running`, `paused` ou `ended`), `endsAt` e `remaining`.
- **O tempo vem do relógio, não de contagem de ticks:** a cada 100 ms, `step()` calcula `endsAt - Date.now()`. Assim não acumula atraso, e se a aba ficar em segundo plano o tempo continua certo ao voltar.
- **Uma única função desenha a tela:** `render()` lê o estado e atualiza tempo, cor, textos e botões. Toda ação muda o estado e chama `render()`.

### Função de cada arquivo

**`index.html`**: só estrutura. Os textos não ficam no HTML: os elementos marcam a chave de tradução com `data-i18n` (texto), `data-i18n-aria` (`aria-label`) ou `data-i18n-placeholder`. Contém o app (`#app`), o escurecimento (`#scrim`) e as duas folhas (`<dialog>`): Ajustes e Editar modo.

**`style.css`**:
- Cada estado do timer (normal, reta final, fim) define uma paleta: fundo, painéis, itens, destaque e texto. As cores são registradas com `@property`, então a troca entre estados é animada.
- Componentes no estilo Material 3: botão segmentado, botões preenchidos e tonais, chip, listas agrupadas e campos.
- Ao tocar, o botão ganha uma camada de estado e os cantos se fecham um pouco.
- Respeita `prefers-reduced-motion`, `prefers-contrast` e as safe areas do iPhone.

**`locales/en.js` e `locales/pt-BR.js`**: um objeto de textos por idioma, com as mesmas chaves. Para adicionar um idioma: crie outro arquivo, inclua no `index.html`, em `SUPPORTED_LANGS` (`app.js`), no seletor de idioma e em `FILES` (`sw.js`).

**`sheets.js`**: comportamento das folhas, sem saber nada do timer. `Sheets.open(dialog)` e `Sheets.close(dialog)`.
- **Movimento:** uma mola simulada a cada quadro. Ela sempre parte da posição atual, então dá para segurar a folha no meio da animação.
- **Arrastar:** pelo topo, a folha acompanha o dedo. Ao soltar, a velocidade projeta onde ela pararia, e isso decide se fecha ou volta. Puxar para cima tem resistência elástica.
- **Fechar:** também fecha com Esc, com toque fora da folha ou em botões com `data-close`.
- **Sobreposição:** com uma folha aberta, o fundo escurece; com duas, a de baixo também.

**`app.js`**, em seções:
- *i18n*: `t(chave)` busca o texto no idioma ativo. `applyLanguage()` escolhe o idioma (manual ou o primeiro `pt`/`en` de `navigator.languages`, senão inglês), preenche os `data-i18n*` e atualiza `<html lang>` e o título.
- *Sons*: catálogo `SOUNDS`, cada som é uma lista de tons gerados com Web Audio (sem arquivos). `play()` não toca nada se o mudo estiver ligado.
- *Storage*: `load()` e `save()`, com validação de cada modo. O modo inicial tem `name: null` e mostra o nome traduzido.
- *Timer*: `restart()` (toque na tela), `stop()` (troca de modo ou de tempo), `step()` (tique a cada múltiplo do intervalo, a cada segundo na reta final, alarme e vibração no fim) e Wake Lock, que é pedido de novo ao voltar para a aba.
- *Modos e editor*: lista de modos, criar, editar, duplicar e excluir (dois toques). Sempre sobra pelo menos um modo.
- *Início*: primeiro desenho da tela e registro do service worker.

**`sw.js`**: na instalação, guarda os arquivos de `FILES` no cache. Depois, toda requisição tenta a rede primeiro, com limite de 3 s, e atualiza o cache. Sem rede, ou com rede lenta, responde do cache. Por isso quem já instalou recebe a versão nova sempre que abre online, sem precisar mudar versão a cada deploy. Só mude `CACHE` (e `FILES`) quando adicionar, remover ou renomear arquivos.

**`manifest.webmanifest`**: nome neutro ("Timer"), `display: standalone`, cores e ícones 192 e 512, normal e maskable. O iPhone usa o `apple-touch-icon.png`, referenciado no HTML.

**`.github/workflows/deploy.yml`**: em push na `main`, publica a pasta `site/` no GitHub Pages com as actions oficiais (`checkout`, `configure-pages`, `upload-pages-artifact`, `deploy-pages`). Sem build e sem branch `gh-pages`.

**`og.png`**: imagem da prévia do link (WhatsApp, Telegram etc.), referenciada pelas tags `og:` do `index.html`.

## Deploy

Cada push na `main` publica a pasta `site/` no GitHub Pages pelo workflow [`deploy.yml`](.github/workflows/deploy.yml).

Para publicar um fork, em Settings > Pages > Source escolha **GitHub Actions**. Domínio próprio é opcional; o PWA só precisa de HTTPS. Se mudar o endereço, atualize as URLs absolutas das tags `og:` em `site/index.html`.

## Licença

[MIT](LICENSE)

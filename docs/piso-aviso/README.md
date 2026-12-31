# Aviso INMET 56942 — projeto-fonte (modelo editorial Chuva JF)

Vídeo vertical de aviso do INMET no modelo "editorial" do @chuvajf.com.br: mapa em tela
cheia, municípios subindo em relevo, ícones em hexágono, orientação oficial e fecho com CTA.
Este projeto gerou o aviso **56942** (tempestade, perigo potencial/amarelo, Juiz de Fora,
01/01/2027 00h00–23h59).

Master de referência: `master.mp4` (1080x1920, 60fps, 33,3s). O arquivo ficou fora do zip
por tamanho; está em `/downloads/chuvajf-56942-aviso-v3.mp4`.

## Como rodar

Requisitos: `python3`, `google-chrome` (headless), `websocket-client` (pip) e `ffmpeg`.

```
cd piso-56942-editorial
python3 capture.py --mix                 # gera mix.wav (narração + cama sonora) = 33,3s
python3 capture.py --part 0 600          # capture-0.ivf     (0–10s)
python3 capture.py --part 600 1200       # capture-600.ivf   (10–20s)
python3 capture.py --part 1200 1998      # capture-1200.ivf  (20–33,3s)
ffmpeg -y -f concat -safe 0 -i list.txt -i mix.wav \
  -c:v libx264 -preset medium -crf 17 -pix_fmt yuv420p -r 60 \
  -c:a aac -b:a 160k -movflags +faststart aviso.mp4
```

`list.txt` lista os três `.ivf` na ordem. O número de frames é `round(duração × 60)`.

Frames de prévia sem renderizar o vídeo inteiro:

```
python3 capture.py 12.4 19.6 31.5        # grava /downloads/chuvajf-previa-<t>.jpg
```

Conferir sempre no arquivo final, não só no canvas:

```
ffmpeg -ss 12.4 -i aviso.mp4 -frames:v 1 -q:v 3 frame.jpg
```

## Onde trocar os dados de cada aviso

Tudo em `motion.js`:

- `const S = {...}` — tempos de cada bloco (`impacts`, `tip`, `hook`, `comment`, `like`,
  `link`, `duration`). Medir no WAV novo (ver abaixo).
- `names`, `ids`, `pops`, `locations`, `cityOnsets` — municípios citados na narração, código
  IBGE, população, coordenadas e o instante em que cada um sobe.
- `pill('INMET  /  AVISO AMARELO', ...)`, `word('AVISO INMET 56942', ...)`, `riskIcon(...)`,
  `orient(...)`, `outro(...)` — textos do aviso, riscos, orientação e fecho.
- Rodapé do mapa: `RADAR OBSERVADO · <data> · <janela>` + número do aviso + créditos.

Assets:

- `assets/voice.wav` — narração (Achird), 24 kHz mono.
- `assets/orient-tower.jpg`, `assets/orient-street.jpg`, `assets/outro-storm.jpg` — imagens de
  fundo da orientação (dois planos) e do fecho, geradas por IA (sem texto embutido, sem
  logotipo, cidade genérica: não são fotos de Juiz de Fora).
- `assets/radar.json` — rótulos do radar (data/hora da janela observada).
- `assets/wide-radar0..4.png` — frames do radar (RainViewer).
- `assets/terrain-full.jpg` — satélite (NASA GIBS / Landsat WELD).
- `assets/<código IBGE>.json` — malhas municipais (IBGE).

## Sincronizar as cenas pelo áudio

```
ffmpeg -i assets/voice.wav -af "silencedetect=noise=-30dB:d=0.18" -f null - 2>&1 | grep silence
```

Cada silência relevante é fim de frase. Com o texto da narração em mãos, dá para casar
frase → bloco e atualizar `S` e os cues. Depois refazer `--mix` e os três `--part`.

## Regras fixas deste modelo (não negociáveis)

1. Mapa em tela cheia em todas as cenas, sem faixa escura em cima, embaixo ou nas laterais.
2. Cada município citado sobe em relevo com contorno brilhante **no momento em que é falado**,
   com nome + população real (IBGE) e fonte.
3. Ícones desenhados no canvas em hexágono (`hexBase` / `glyph` / `pylonGlyph` / `boardGlyph`).
   Este é o padrão aprovado em 31/12 para os próximos avisos — não recortar ícone de vídeo antigo.
4. **Orientação sempre nova:** não repetir fundo, texto nem animação de avisos anteriores; a
   instrução vem do texto oficial do aviso do INMET. A cena usa imagem de verdade (gerada por
   IA) com movimento contínuo — câmera empurrando, chuva procedural por cima, entrada com
   easing. Nunca card chapado, ícone parado em fundo liso ou slide de texto sobre gradiente.
   Dois planos com corte suave funcionam bem para uma frase longa.
5. **Fecho sempre novo e sempre com os três itens:** gancho para comentar, chamada de like e
   link na bio — falados e escritos na tela, legíveis. Também sobre imagem em movimento
   (cidade no temporal funciona), com um flash de relâmpago marcando as viradas.
   Etiquetas de município: fundo transparente, mesmo estilo da etiqueta de Juiz de Fora
   (nome 18 px + "X habitantes" 11 px, com sombra e o ponto marcador) — nada de caixa escura.
6. Créditos das fontes realmente usadas no rodapé; radar com a janela observada.
7. 1080x1920, 60fps. Instagram 9:16 tela cheia (reel fora da grade); TikTok sem música famosa
   (a trilha é gerada no próprio `mixFixed`).
8. Nada de legenda palavra a palavra e nada de mascote.

## Notas

- `/tmp` não persiste entre sessões. Este projeto mora em
  `/workspace/chuvajf-56942/piso-56942-editorial/`.
- `capture.py` abre o Chrome headless com `--remote-debugging-port=0`, serve a pasta por HTTP
  e captura via `VideoEncoder` (VP8) em ritmo fixo de 1/60 s.
- `mixFixed()` monta o áudio: narração em 0,90 + cama de tensão sintetizada + chuva + whooshes
  e ticks nos cues. Sem samples externos.
- As imagens de fundo da orientação e do fecho foram geradas por IA. Se a peça for publicada,
  vale sinalizar na legenda que são imagens ilustrativas geradas por IA.

# A Random Voxel game

Um jogo sandbox voxel leve, modular e direto no navegador, construído em **WebGL2** puro com texturas **8×8** procedurais, 4 biomas, física real de água/areia/cascalho, escadas, lajes, controles para celular e salvamento local via **IndexedDB**.

## Recursos

- **Geração de terreno com 4 biomas**: Planície Verdejante, Deserto Dourado, Taiga Nevada e Selva Tropical, com cavernas 3D, rios, montanhas, minérios e árvores sem corte entre chunks.
- **Texturas 8×8**: atlas `TEXTURE_2D_ARRAY` com filtro `NEAREST` e ícones pixelados para hotbar e inventário criativo.
- **Modo Criativo e Sobrevivência**: voo no Criativo (`2x Espaço` ou `F`), inventário criativo pesquisável por categoria (`E`), mineração progressiva e dano de queda no Sobrevivência.
- **Física real**:
  - **Água** com fluxo celular (quedas d'água, espalhamento com busca de queda, fontes infinitas e natação).
  - **Areia e Cascalho** com queda animada por gravidade.
- **Construção completa**: mais de 50 blocos, incluindo **lajes** (inferior/superior e junção em bloco inteiro) e **escadas** direcionais e invertidas.
- **Otimização**: chunks `16×128×16`, *greedy meshing* com oclusão ambiental (AO), *frustum culling* e orçamento por frame.
- **Controles para celular**: analógico virtual, área de câmera *touch*, botões de ação e modo automático/manual nas configurações.
- **Menu completo e salvamento local**: menu inicial sobre panorama 3D, gerenciador de mundos (criar, jogar, exportar/importar JSON e excluir), configurações (PT-BR / EN), controles, pausa e créditos.
- **Interface flat (`desing`)**: cantos retos (`border-radius: 0`), cores sólidas, tipografia em `px`, zero gradientes e sem sombras.

## Como executar

1. **Recomendado (com sons `.ogg` externos):** sirva a pasta com um servidor HTTP local (ex.: Live Server no VS Code ou `npx serve .`) e abra no navegador.
2. **Direto pelo arquivo:** abra `index.html` no navegador. Todos os módulos funcionam offline sem dependências externas (e o áudio usa automaticamente o sintetizador Web Audio API de reserva caso o navegador bloqueie `fetch` em `file://`).

## Estrutura de arquivos

```text
index.html          # Interface e menus
styles.css          # Sistema visual flat responsivo
assets/audio/       # Efeitos sonoros CC0 (.ogg) da Kenney
js/
  i18n.js           # Traduções (PT-BR / EN)
  noise.js          # PRNG e ruído Simplex 2D/3D
  blocks.js         # Registro de blocos, lajes, escadas e biomas
  textures.js       # Geração procedural de texturas 8×8 e ícones
  audio.js          # Player Web Audio API + reserva procedural
  storage.js        # IndexedDB com compressão RLE + export/import JSON
  mesher.js         # Greedy meshing, AO, lajes, escadas e água
  renderer.js       # Renderizador WebGL2, céu, nuvens 3D e frustum culling
  world.js          # Geração de chunks, iluminação e física de fluidos/queda
  physics.js        # Raycast DDA e colisões AABB com auto-step
  player.js         # Movimento, voo, natação e colocação/quebra
  mobile.js         # Controles virtuais multi-touch
  ui.js             # Menus, mundos, configurações, inventário e créditos
  game.js           # Loop principal e integração geral
```

## Créditos

- **Efeitos sonoros:** agradecimento especial a **Kenney** ([kenney.nl](https://kenney.nl)) pelos pacotes gratuitos *Impact Sounds* ([kenney.nl/assets/impact-sounds](https://kenney.nl/assets/impact-sounds)) e *Interface Sounds* ([kenney.nl/assets/interface-sounds](https://kenney.nl/assets/interface-sounds)), distribuídos sob licença **CC0 (Domínio Público)**.
- **Efeitos de água e reserva procedural:** sintetizados via Web Audio API.
